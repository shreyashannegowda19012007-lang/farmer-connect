import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  PaymentStatus,
  Prisma,
  ProduceStatus,
  ReservationStatus,
  Role,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { acquireLockWithWait, releaseLock } from '../../infra/redis';
import {
  enqueueNotification,
  registerReservationSweeper,
  scheduleReservationExpiry,
} from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { escrowService } from '../escrow/escrow.service';
import { calculateOrderGrossPaise } from '../payments/feeCalculator';
import { isPositiveFiniteNumber, isValidUUID, roundQuantity } from '../../utils/validation';

export interface ReserveItemInput {
  produceId: string;
  quantity: number;
  pickupSlotId?: string | null;
  tripId?: string | null;
}

async function acquireSortedProduceLocks(produceIds: string[]): Promise<Array<{ key: string; token: string }>> {
  const uniqueSorted = [...new Set(produceIds)].sort();
  const acquired: Array<{ key: string; token: string }> = [];
  for (const id of uniqueSorted) {
    const key = `produce-stock:${id}`;
    const token = await acquireLockWithWait(key, 8000, 4500);
    if (!token) {
      for (const prev of acquired) {
        await releaseLock(prev.key, prev.token);
      }
      throw new Error('CONCURRENT_LOCK_BUSY');
    }
    acquired.push({ key, token });
  }
  return acquired;
}

async function releaseSortedProduceLocks(acquired: Array<{ key: string; token: string }>) {
  for (const item of acquired) {
    await releaseLock(item.key, item.token);
  }
}

export class BookingsService {
  async getActiveReservedQtyInTx(
    tx: Prisma.TransactionClient,
    produceId: string,
    excludeTravellerUnconverted?: string
  ): Promise<number> {
    const agg = await tx.stockReservation.aggregate({
      where: {
        produceId,
        status: ReservationStatus.ACTIVE,
        expiresAt: { gt: new Date() },
        ...(excludeTravellerUnconverted
          ? {
              NOT: {
                travellerId: excludeTravellerUnconverted,
                orderId: null,
              },
            }
          : {}),
      },
      _sum: { quantity: true },
    });
    return roundQuantity(agg._sum.quantity ?? 0);
  }

  async getCart(travellerId: string) {
    const now = new Date();
    const [items, reservations] = await Promise.all([
      prisma.cartItem.findMany({
        where: { travellerId },
        orderBy: { createdAt: 'asc' },
        include: {
          produce: {
            include: {
              supplier: { select: { id: true, name: true, location: true, verificationStatus: true } },
              photos: { orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
            },
          },
          pickupSlot: true,
        },
      }),
      prisma.stockReservation.findMany({
        where: {
          travellerId,
          status: ReservationStatus.ACTIVE,
          orderId: null,
          expiresAt: { gt: now },
        },
        orderBy: { expiresAt: 'asc' },
      }),
    ]);

    const enrichedItems = await Promise.all(
      items.map(async item => {
        const reservedByOthers = await prisma.stockReservation.aggregate({
          where: {
            produceId: item.produceId,
            status: ReservationStatus.ACTIVE,
            expiresAt: { gt: now },
            NOT: { travellerId, orderId: null },
          },
          _sum: { quantity: true },
        });
        const availableNowQty = roundQuantity(
          Math.max(0, item.produce.quantity - (reservedByOthers._sum.quantity ?? 0))
        );
        return {
          ...item,
          availableNowQty,
          lineTotalPaise: calculateOrderGrossPaise(item.unitPrice, item.quantity),
        };
      })
    );

    const totalAmountPaise = enrichedItems.reduce((sum, it) => sum + it.lineTotalPaise, 0);
    const expiresAt = reservations.length > 0 ? reservations[0].expiresAt : null;

    return {
      items: enrichedItems,
      activeReservations: reservations,
      totalAmountPaise,
      expiresAt,
    };
  }

  async upsertCartItem(travellerId: string, input: ReserveItemInput) {
    if (!isValidUUID(input.produceId) || !isPositiveFiniteNumber(input.quantity)) {
      throw new Error('VALIDATION:Valid produceId and positive quantity are required');
    }
    const qty = roundQuantity(input.quantity);
    if (qty <= 0) throw new Error('VALIDATION:Quantity must be positive');

    const produce = await prisma.produce.findUnique({ where: { id: input.produceId } });
    if (!produce) throw new Error('PRODUCE_NOT_FOUND');
    if (produce.status !== ProduceStatus.AVAILABLE || produce.quantity <= 0) {
      throw new Error('PRODUCE_UNAVAILABLE');
    }

    const effectiveMin = Math.min(produce.minOrderQty, produce.quantity);
    if (qty < effectiveMin) throw new Error('ORDER_BELOW_MIN_QTY');
    if (produce.maxOrderQty !== null && qty > produce.maxOrderQty) {
      throw new Error('ORDER_ABOVE_MAX_QTY');
    }

    const now = new Date();
    const reservedOthers = await prisma.stockReservation.aggregate({
      where: {
        produceId: produce.id,
        status: ReservationStatus.ACTIVE,
        expiresAt: { gt: now },
        NOT: { travellerId, orderId: null },
      },
      _sum: { quantity: true },
    });
    const availableNow = roundQuantity(produce.quantity - (reservedOthers._sum.quantity ?? 0));
    if (availableNow < qty) {
      throw new Error('INSUFFICIENT_INVENTORY');
    }

    if (input.pickupSlotId) {
      const slot = await prisma.pickupSlot.findUnique({ where: { id: input.pickupSlotId } });
      if (!slot || slot.produceId !== produce.id || !slot.isActive || slot.slotEnd <= now) {
        throw new Error('SLOT_UNAVAILABLE');
      }
      if (slot.bookedCount >= slot.maxBookings) {
        throw new Error('SLOT_FULL');
      }
    }

    if (input.tripId) {
      const trip = await prisma.trip.findUnique({ where: { id: input.tripId } });
      if (!trip || trip.travellerId !== travellerId) {
        throw new Error('INVALID_TRIP');
      }
    }

    return await prisma.cartItem.upsert({
      where: {
        travellerId_produceId: { travellerId, produceId: produce.id },
      },
      update: {
        quantity: qty,
        unitPrice: produce.expectedPrice,
        pickupSlotId: input.pickupSlotId !== undefined ? input.pickupSlotId : undefined,
        tripId: input.tripId !== undefined ? input.tripId : undefined,
      },
      create: {
        travellerId,
        produceId: produce.id,
        quantity: qty,
        unitPrice: produce.expectedPrice,
        pickupSlotId: input.pickupSlotId || null,
        tripId: input.tripId || null,
      },
      include: {
        produce: { select: { id: true, crop: true, unit: true, expectedPrice: true } },
        pickupSlot: true,
      },
    });
  }

  async removeCartItem(travellerId: string, itemId: string) {
    const item = await prisma.cartItem.findUnique({ where: { id: itemId } });
    if (!item || item.travellerId !== travellerId) {
      throw new Error('CART_ITEM_NOT_FOUND');
    }
    await prisma.cartItem.delete({ where: { id: itemId } });
  }

  async clearCart(travellerId: string) {
    await prisma.$transaction(async tx => {
      await tx.stockReservation.updateMany({
        where: { travellerId, status: ReservationStatus.ACTIVE, orderId: null },
        data: { status: ReservationStatus.RELEASED },
      });
      await tx.cartItem.deleteMany({ where: { travellerId } });
    });
  }

  async reserveCart(
    travellerId: string,
    actorRole: Role,
    options: { items?: ReserveItemInput[]; ttlMinutes?: number } = {},
    req?: Request
  ) {
    let targetItems: ReserveItemInput[] = [];
    if (options.items && options.items.length > 0) {
      for (const it of options.items) {
        if (!isValidUUID(it.produceId) || !isPositiveFiniteNumber(it.quantity)) {
          throw new Error('VALIDATION:Each item requires a valid produceId and positive quantity');
        }
      }
      targetItems = options.items;
    } else {
      const cartItems = await prisma.cartItem.findMany({ where: { travellerId } });
      if (cartItems.length === 0) throw new Error('EMPTY_CART');
      targetItems = cartItems.map(c => ({
        produceId: c.produceId,
        quantity: c.quantity,
        pickupSlotId: c.pickupSlotId,
        tripId: c.tripId,
      }));
    }

    const ttlMinutes =
      options.ttlMinutes && options.ttlMinutes > 0 && options.ttlMinutes <= 120
        ? options.ttlMinutes
        : ENV.RESERVATION_TTL_MINUTES || 15;
    const ttlMs = ttlMinutes * 60_000;
    const expiresAt = new Date(Date.now() + ttlMs);

    const locks = await acquireSortedProduceLocks(targetItems.map(i => i.produceId));
    try {
      const reservations = await prisma.$transaction(async tx => {
        const created: Array<Awaited<ReturnType<typeof tx.stockReservation.create>>> = [];
        const sortedItems = [...targetItems].sort((a, b) => a.produceId.localeCompare(b.produceId));
        const now = new Date();

        // Release any un-checked-out ACTIVE reservations held by this traveller for these products
        await tx.stockReservation.updateMany({
          where: {
            travellerId,
            produceId: { in: sortedItems.map(i => i.produceId) },
            status: ReservationStatus.ACTIVE,
            orderId: null,
          },
          data: { status: ReservationStatus.RELEASED },
        });

        for (const item of sortedItems) {
          const qty = roundQuantity(item.quantity);
          // Row-level PostgreSQL lock inside transaction for absolute concurrency isolation
          await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${item.produceId} FOR UPDATE`;
          const produce = await tx.produce.findUnique({ where: { id: item.produceId } });
          if (!produce) throw new Error('PRODUCE_NOT_FOUND');
          if (produce.status !== ProduceStatus.AVAILABLE || produce.quantity <= 0) {
            throw new Error('PRODUCE_UNAVAILABLE');
          }

          const effectiveMin = Math.min(produce.minOrderQty, produce.quantity);
          if (qty < effectiveMin) throw new Error('ORDER_BELOW_MIN_QTY');
          if (produce.maxOrderQty !== null && qty > produce.maxOrderQty) {
            throw new Error('ORDER_ABOVE_MAX_QTY');
          }

          const activeReserved = await this.getActiveReservedQtyInTx(tx, produce.id);
          const bookable = roundQuantity(produce.quantity - activeReserved);
          if (bookable < qty) {
            throw new Error('INSUFFICIENT_INVENTORY');
          }

          if (item.pickupSlotId) {
            const slot = await tx.pickupSlot.findUnique({ where: { id: item.pickupSlotId } });
            if (!slot || slot.produceId !== produce.id || !slot.isActive || slot.slotEnd <= now) {
              throw new Error('SLOT_UNAVAILABLE');
            }
            if (slot.bookedCount >= slot.maxBookings) {
              throw new Error('SLOT_FULL');
            }
          }

          // Keep CartItem synced when reserving directly via items array
          await tx.cartItem.upsert({
            where: { travellerId_produceId: { travellerId, produceId: produce.id } },
            update: {
              quantity: qty,
              unitPrice: produce.expectedPrice,
              pickupSlotId: item.pickupSlotId ?? undefined,
              tripId: item.tripId ?? undefined,
            },
            create: {
              travellerId,
              produceId: produce.id,
              quantity: qty,
              unitPrice: produce.expectedPrice,
              pickupSlotId: item.pickupSlotId || null,
              tripId: item.tripId || null,
            },
          });

          const resRow = await tx.stockReservation.create({
            data: {
              travellerId,
              produceId: produce.id,
              pickupSlotId: item.pickupSlotId || null,
              quantity: qty,
              status: ReservationStatus.ACTIVE,
              expiresAt,
            },
          });
          created.push(resRow);
        }

        return created;
      });

      for (const r of reservations) {
        await scheduleReservationExpiry(r.id, ttlMs);
        await auditService.record({
          actorId: travellerId,
          actorRole,
          action: AuditAction.CART_RESERVED,
          entityType: 'StockReservation',
          entityId: r.id,
          metadata: { produceId: r.produceId, quantity: r.quantity, expiresAt: expiresAt.toISOString() },
          req,
        });
      }

      void analyticsService.trackEvent({
        eventName: 'cart_reserved',
        userId: travellerId,
        role: actorRole,
        properties: { count: reservations.length },
        requestId: req?.id ? String(req.id) : null,
      });

      return { reservations, expiresAt };
    } finally {
      await releaseSortedProduceLocks(locks);
    }
  }

  async checkoutBooking(
    travellerId: string,
    actorRole: Role,
    input: { tripId?: string; pickupSlotId?: string; ttlMinutes?: number } = {},
    req?: Request
  ) {
    const now = new Date();
    const activeReservations = await prisma.stockReservation.findMany({
      where: {
        travellerId,
        status: ReservationStatus.ACTIVE,
        orderId: null,
        expiresAt: { gt: now },
      },
    });
    const cartItems = await prisma.cartItem.findMany({ where: { travellerId } });

    if (activeReservations.length === 0 && cartItems.length === 0) {
      throw new Error('EMPTY_CART');
    }

    let inputSlotProduceId: string | null = null;
    if (input.pickupSlotId) {
      const slotRow = await prisma.pickupSlot.findUnique({
        where: { id: input.pickupSlotId },
        select: { produceId: true },
      });
      if (!slotRow) throw new Error('SLOT_UNAVAILABLE');
      inputSlotProduceId = slotRow.produceId;
    }

    const checkoutItems: Array<{
      produceId: string;
      quantity: number;
      pickupSlotId: string | null;
      tripId: string | null;
      reservationId: string | null;
    }> =
      activeReservations.length > 0
        ? activeReservations.map(r => {
            const matchingCart = cartItems.find(c => c.produceId === r.produceId);
            const fallbackSlot = r.pickupSlotId || matchingCart?.pickupSlotId || null;
            return {
              produceId: r.produceId,
              quantity: r.quantity,
              pickupSlotId:
                input.pickupSlotId && inputSlotProduceId === r.produceId ? input.pickupSlotId : fallbackSlot,
              tripId: input.tripId || matchingCart?.tripId || null,
              reservationId: r.id,
            };
          })
        : cartItems.map(c => ({
            produceId: c.produceId,
            quantity: c.quantity,
            pickupSlotId:
              input.pickupSlotId && inputSlotProduceId === c.produceId ? input.pickupSlotId : c.pickupSlotId || null,
            tripId: input.tripId || c.tripId || null,
            reservationId: null,
          }));

    const ttlMinutes =
      input.ttlMinutes && input.ttlMinutes > 0 && input.ttlMinutes <= 120
        ? input.ttlMinutes
        : ENV.RESERVATION_TTL_MINUTES || 15;
    const orderReservationExpiresAt = new Date(Date.now() + ttlMinutes * 60_000);

    const locks = await acquireSortedProduceLocks(checkoutItems.map(i => i.produceId));
    try {
      const result = await prisma.$transaction(async tx => {
        const sortedItems = [...checkoutItems].sort((a, b) => a.produceId.localeCompare(b.produceId));
        let totalAmountPaise = 0;

        // First validate & reserve/deduct all items atomically
        const prepared: Array<{
          item: (typeof sortedItems)[number];
          supplierId: string;
          crop: string;
          expectedPrice: number;
          slotStart: Date | null;
          slotEnd: Date | null;
        }> = [];

        for (const item of sortedItems) {
          await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${item.produceId} FOR UPDATE`;
          const produce = await tx.produce.findUnique({ where: { id: item.produceId } });
          if (!produce) throw new Error('PRODUCE_NOT_FOUND');
          if (produce.status !== ProduceStatus.AVAILABLE || produce.quantity <= 0) {
            throw new Error('PRODUCE_UNAVAILABLE');
          }

          const effectiveMin = Math.min(produce.minOrderQty, produce.quantity);
          if (item.quantity < effectiveMin) throw new Error('ORDER_BELOW_MIN_QTY');
          if (produce.maxOrderQty !== null && item.quantity > produce.maxOrderQty) {
            throw new Error('ORDER_ABOVE_MAX_QTY');
          }

          // Exclude our own reservation when checking remaining stock
          const otherReserved = await this.getActiveReservedQtyInTx(tx, produce.id, travellerId);
          const available = roundQuantity(produce.quantity - otherReserved);
          if (available < item.quantity) {
            throw new Error('INSUFFICIENT_INVENTORY');
          }

          let slotStart: Date | null = null;
          let slotEnd: Date | null = null;
          if (item.pickupSlotId) {
            await tx.$queryRaw`SELECT "id" FROM "PickupSlot" WHERE "id" = ${item.pickupSlotId} FOR UPDATE`;
            const slot = await tx.pickupSlot.findUnique({ where: { id: item.pickupSlotId } });
            if (!slot || slot.produceId !== produce.id || !slot.isActive || slot.slotEnd <= now) {
              throw new Error('SLOT_UNAVAILABLE');
            }
            if (slot.bookedCount >= slot.maxBookings) {
              throw new Error('SLOT_FULL');
            }
            await tx.pickupSlot.update({
              where: { id: slot.id },
              data: { bookedCount: slot.bookedCount + 1 },
            });
            slotStart = slot.slotStart;
            slotEnd = slot.slotEnd;
          }

          const newQty = roundQuantity(produce.quantity - item.quantity);
          await tx.produce.update({
            where: { id: produce.id },
            data: {
              quantity: newQty,
              status: newQty === 0 ? ProduceStatus.SOLD : ProduceStatus.AVAILABLE,
            },
          });

          totalAmountPaise += calculateOrderGrossPaise(produce.expectedPrice, item.quantity);
          prepared.push({
            item,
            supplierId: produce.supplierId,
            crop: produce.crop,
            expectedPrice: produce.expectedPrice,
            slotStart,
            slotEnd,
          });
        }

        const primaryTripId = input.tripId || prepared.find(p => p.item.tripId)?.item.tripId || null;
        if (primaryTripId) {
          const trip = await tx.trip.findUnique({ where: { id: primaryTripId } });
          if (!trip || trip.travellerId !== travellerId) {
            throw new Error('INVALID_TRIP');
          }
        }

        const bookingGroup = await tx.bookingGroup.create({
          data: {
            travellerId,
            tripId: primaryTripId,
            totalAmountPaise,
            status: 'RESERVED',
          },
        });

        const orders = [];
        for (const p of prepared) {
          const order = await tx.order.create({
            data: {
              produceId: p.item.produceId,
              fulfillmentMode: FulfillmentMode.ROUTE_PICKUP,
              tripId: p.item.tripId || primaryTripId,
              bookingGroupId: bookingGroup.id,
              pickupSlotId: p.item.pickupSlotId,
              pickupWindowStart: p.slotStart,
              pickupWindowEnd: p.slotEnd,
              reservationExpiresAt: orderReservationExpiresAt,
              buyerId: travellerId,
              supplierId: p.supplierId,
              agreedQuantity: p.item.quantity,
              agreedPrice: p.expectedPrice,
              status: OrderStatus.RESERVED,
              events: {
                create: [
                  {
                    status: OrderStatus.RESERVED,
                    description: 'Route-pickup slot and stock reserved by traveller',
                    location: 'Route Pickup',
                  },
                ],
              },
            },
            include: {
              produce: true,
              events: true,
              pickupSlot: true,
            },
          });

          if (p.item.reservationId) {
            await tx.stockReservation.update({
              where: { id: p.item.reservationId },
              data: { status: ReservationStatus.CONVERTED, orderId: order.id },
            });
          }
          orders.push(order);
        }

        await tx.cartItem.deleteMany({
          where: { travellerId, produceId: { in: sortedItems.map(i => i.produceId) } },
        });

        return { bookingGroup, orders };
      });

      await scheduleReservationExpiry(result.bookingGroup.id, ttlMinutes * 60_000);

      await auditService.record({
        actorId: travellerId,
        actorRole,
        action: AuditAction.BOOKING_CREATED,
        entityType: 'BookingGroup',
        entityId: result.bookingGroup.id,
        metadata: {
          orderIds: result.orders.map(o => o.id),
          totalAmountPaise: result.bookingGroup.totalAmountPaise,
        },
        req,
      });

      for (const ord of result.orders) {
        await enqueueNotification({
          type: 'BOOKING_RESERVED',
          orderId: ord.id,
          recipientId: ord.supplierId,
          message: `New route-pickup booking reserved for ${ord.agreedQuantity} of ${ord.produce.crop}`,
        });
      }

      void analyticsService.trackEvent({
        eventName: 'booking_checked_out',
        userId: travellerId,
        role: actorRole,
        entityType: 'BookingGroup',
        entityId: result.bookingGroup.id,
        properties: { orderCount: result.orders.length, totalAmountPaise: result.bookingGroup.totalAmountPaise },
        requestId: req?.id ? String(req.id) : null,
      });

      return result;
    } finally {
      await releaseSortedProduceLocks(locks);
    }
  }

  async sweepExpiredReservations(req?: Request): Promise<{ expiredReservations: number; expiredOrders: number }> {
    const now = new Date();
    let expiredReservations = 0;
    let expiredOrders = 0;

    // 1. Expire un-checked-out StockReservations past TTL
    const staleReservations = await prisma.stockReservation.findMany({
      where: {
        status: ReservationStatus.ACTIVE,
        expiresAt: { lte: now },
      },
      select: { id: true, travellerId: true, produceId: true },
    });

    if (staleReservations.length > 0) {
      const updated = await prisma.stockReservation.updateMany({
        where: {
          id: { in: staleReservations.map(r => r.id) },
          status: ReservationStatus.ACTIVE,
        },
        data: { status: ReservationStatus.EXPIRED },
      });
      expiredReservations = updated.count;
      for (const sr of staleReservations) {
        await auditService.record({
          actorId: req?.user?.id || sr.travellerId,
          actorRole: req?.user?.role || Role.ADMIN,
          action: AuditAction.RESERVATION_EXPIRED,
          entityType: 'StockReservation',
          entityId: sr.id,
          metadata: { produceId: sr.produceId },
          req,
        });
      }
    }

    // 2. Auto-cancel unpaid RESERVED orders whose reservationExpiresAt has passed
    const staleOrders = await prisma.order.findMany({
      where: {
        fulfillmentMode: FulfillmentMode.ROUTE_PICKUP,
        status: OrderStatus.RESERVED,
        reservationExpiresAt: { lte: now },
        payments: {
          none: { status: PaymentStatus.CAPTURED },
        },
      },
      select: { id: true, buyerId: true },
    });

    for (const stale of staleOrders) {
      const didExpire = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${stale.id} FOR UPDATE`;
        const ord = await tx.order.findUnique({
          where: { id: stale.id },
          include: { payments: true },
        });
        if (
          !ord ||
          ord.status !== OrderStatus.RESERVED ||
          !ord.reservationExpiresAt ||
          ord.reservationExpiresAt > now ||
          ord.payments.some(p => p.status === PaymentStatus.CAPTURED)
        ) {
          return false;
        }

        await tx.order.update({
          where: { id: ord.id },
          data: { status: OrderStatus.CANCELLED },
        });

        await tx.orderEvent.create({
          data: {
            orderId: ord.id,
            status: OrderStatus.CANCELLED,
            description: 'Reservation expired automatically due to non-payment within hold window',
            location: 'System Sweeper',
          },
        });

        await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${ord.produceId} FOR UPDATE`;
        const produce = await tx.produce.findUnique({ where: { id: ord.produceId } });
        if (produce) {
          await tx.produce.update({
            where: { id: produce.id },
            data: {
              quantity: roundQuantity(produce.quantity + ord.agreedQuantity),
              status: ProduceStatus.AVAILABLE,
            },
          });
        }

        if (ord.pickupSlotId) {
          await tx.$queryRaw`SELECT "id" FROM "PickupSlot" WHERE "id" = ${ord.pickupSlotId} FOR UPDATE`;
          await tx.pickupSlot.updateMany({
            where: { id: ord.pickupSlotId, bookedCount: { gt: 0 } },
            data: { bookedCount: { decrement: 1 } },
          });
        }

        await escrowService.cancelOrderEscrowInTx(tx, ord.id);
        return true;
      });

      if (didExpire) {
        expiredOrders += 1;
        await auditService.record({
          actorId: req?.user?.id || stale.buyerId,
          actorRole: req?.user?.role || Role.ADMIN,
          action: AuditAction.RESERVATION_EXPIRED,
          entityType: 'Order',
          entityId: stale.id,
          req,
        });
      }
    }

    return { expiredReservations, expiredOrders };
  }
}

export const bookingsService = new BookingsService();
registerReservationSweeper(() => bookingsService.sweepExpiredReservations());
