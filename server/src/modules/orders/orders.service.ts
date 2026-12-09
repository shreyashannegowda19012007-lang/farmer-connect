import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  ProduceStatus,
  RefundReason,
  RequirementStatus,
  ReservationStatus,
  Role,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { acquireLockWithWait, releaseLock } from '../../infra/redis';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { forecastingService } from '../ai/forecasting/forecasting.service';
import { EscrowService } from '../escrow/escrow.service';
import { handoverService } from '../handover/handover.service';
import {
  calculateOrderGrossPaise,
  calculatePolicyCancellationSplit,
  resolveBulkDiscountPricing,
} from '../payments/feeCalculator';
import { normalizeCrop, normalizeGrade, roundQuantity } from '../../utils/validation';
import { validateOrderTransition } from './orders.stateMachine';

const escrowService = new EscrowService();

export class OrdersService {
  async listOrders(userId: string, role: Role) {
    const whereClause =
      role === Role.ADMIN
        ? {}
        : {
            OR: [{ buyerId: userId }, { supplierId: userId }, { produce: { managedByFpoId: userId } }],
          };

    return await prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { name: true, location: true } },
        supplier: { select: { name: true, location: true } },
        produce: { select: { crop: true, unit: true, managedByFpoId: true, pickupPointName: true, bulkDiscountTiers: true } },
        pickupSlot: true,
        trip: { select: { id: true, originName: true, destinationName: true, departureTime: true } },
        handoverRecord: { select: { verifiedAt: true, verificationMethod: true, otpExpiresAt: true } },
        shipment: {
          select: {
            id: true,
            provider: true,
            externalTrackingId: true,
            awbNumber: true,
            status: true,
            currentLat: true,
            currentLng: true,
            etaMinutes: true,
            lastPingAt: true,
          },
        },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async listMine(userId: string) {
    return await prisma.order.findMany({
      where: {
        OR: [{ buyerId: userId }, { supplierId: userId }, { produce: { managedByFpoId: userId } }],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { name: true, location: true } },
        supplier: { select: { name: true, location: true } },
        produce: { select: { crop: true, unit: true, managedByFpoId: true, pickupPointName: true, bulkDiscountTiers: true } },
        pickupSlot: true,
        trip: { select: { id: true, originName: true, destinationName: true, departureTime: true } },
        handoverRecord: { select: { verifiedAt: true, verificationMethod: true, otpExpiresAt: true } },
        shipment: {
          select: {
            id: true,
            provider: true,
            externalTrackingId: true,
            awbNumber: true,
            status: true,
            currentLat: true,
            currentLng: true,
            etaMinutes: true,
            lastPingAt: true,
          },
        },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async getById(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { id: true, name: true, location: true, averageRating: true, ratingCount: true } },
        supplier: { select: { id: true, name: true, location: true, averageRating: true, ratingCount: true } },
        produce: true,
        pickupSlot: true,
        trip: true,
        handoverRecord: { select: { verifiedAt: true, verificationMethod: true, otpExpiresAt: true } },
        shipment: { include: { pings: { orderBy: { recordedAt: 'asc' }, take: 20 } } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!order) throw new Error('ORDER_NOT_FOUND');
    const isDelegatedFpo = role === Role.FPO && order.produce?.managedByFpoId === userId;
    if (order.buyerId !== userId && order.supplierId !== userId && !isDelegatedFpo && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }
    return order;
  }

  async createOrder(
    buyerId: string,
    produceId: string,
    requirementId: string | undefined,
    orderQty: number,
    req?: Request
  ) {
    const lockToken = await acquireLockWithWait(`produce-stock:${produceId}`, 8000, 2000);
    if (!lockToken) {
      throw new Error('CONCURRENT_LOCK_BUSY');
    }
    try {
      const order = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${produceId} FOR UPDATE`;
        const produce = await tx.produce.findUnique({ where: { id: produceId } });
        if (!produce) throw new Error('PRODUCE_NOT_FOUND');
        if (produce.status !== ProduceStatus.AVAILABLE) throw new Error('PRODUCE_UNAVAILABLE');

        const activeReservedAgg = await tx.stockReservation.aggregate({
          where: {
            produceId,
            status: ReservationStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
          _sum: { quantity: true },
        });
        const bookableQty = roundQuantity(produce.quantity - (activeReservedAgg._sum.quantity ?? 0));
        if (bookableQty < orderQty) throw new Error('INSUFFICIENT_INVENTORY');
        const effectiveMin = Math.min(produce.minOrderQty, produce.quantity);
        if (orderQty < effectiveMin) throw new Error('ORDER_BELOW_MIN_QTY');
        if (produce.maxOrderQty !== null && orderQty > produce.maxOrderQty) {
          throw new Error('ORDER_ABOVE_MAX_QTY');
        }

        if (requirementId) {
          await tx.$queryRaw`SELECT "id" FROM "Requirement" WHERE "id" = ${requirementId} FOR UPDATE`;
          const reqCheck = await tx.requirement.findUnique({ where: { id: requirementId } });
          if (!reqCheck || reqCheck.buyerId !== buyerId || reqCheck.status !== RequirementStatus.OPEN) {
            throw new Error('INVALID_REQUIREMENT');
          }
          if (
            normalizeCrop(reqCheck.crop) !== normalizeCrop(produce.crop) ||
            normalizeGrade(reqCheck.qualityGrade) !== normalizeGrade(produce.qualityGrade)
          ) {
            throw new Error('REQUIREMENT_MISMATCH');
          }
          if (orderQty > reqCheck.quantity) {
            throw new Error('REQUIREMENT_QUANTITY_EXCEEDED');
          }

          const remainingReqQty = roundQuantity(reqCheck.quantity - orderQty);
          await tx.requirement.update({
            where: { id: requirementId },
            data: {
              quantity: remainingReqQty,
              status: remainingReqQty === 0 ? RequirementStatus.FULFILLED : RequirementStatus.OPEN,
            },
          });
        }

        const newQuantity = roundQuantity(produce.quantity - orderQty);
        const newProduceStatus = newQuantity === 0 ? ProduceStatus.SOLD : ProduceStatus.AVAILABLE;

        const bulkPricing = resolveBulkDiscountPricing({
          baseUnitPriceInr: produce.expectedPrice,
          quantity: orderQty,
          bulkDiscountTiers: produce.bulkDiscountTiers,
        });

        await tx.produce.update({
          where: { id: produceId },
          data: {
            quantity: newQuantity,
            status: newProduceStatus,
          },
        });

        const orderDesc =
          bulkPricing.discountBps > 0
            ? `Order placed by buyer (${(bulkPricing.discountBps / 100).toFixed(1)}% bulk tier discount applied: Rs ${bulkPricing.effectiveUnitPriceInr}/kg vs Rs ${produce.expectedPrice}/kg)`
            : 'Order placed by buyer';

        return await tx.order.create({
          data: {
            produceId,
            requirementId: requirementId || null,
            fulfillmentMode: FulfillmentMode.B2B_DELIVERY,
            buyerId,
            supplierId: produce.supplierId,
            agreedQuantity: orderQty,
            agreedPrice: bulkPricing.effectiveUnitPriceInr,
            status: OrderStatus.PENDING,
            events: {
              create: [
                {
                  status: OrderStatus.PENDING,
                  description: orderDesc,
                  location: 'System',
                },
              ],
            },
          },
          include: {
            produce: true,
            events: true,
          },
        });
      });

      await auditService.record({
        actorId: buyerId,
        actorRole: Role.BUYER,
        action: AuditAction.ORDER_CREATED,
        entityType: 'Order',
        entityId: order.id,
        metadata: {
          produceId,
          requirementId: requirementId || null,
          agreedQuantity: order.agreedQuantity,
          agreedPrice: order.agreedPrice,
        },
        req,
      });

      await enqueueNotification({
        type: 'ORDER_CREATED',
        orderId: order.id,
        recipientId: order.supplierId,
        message: `New order placed for ${order.agreedQuantity} kg of ${order.produce.crop}`,
      });

      return order;
    } finally {
      if (lockToken) {
        await releaseLock(`produce-stock:${produceId}`, lockToken);
      }
    }
  }

  async updateStatus(
    orderId: string,
    actorId: string,
    actorRole: Role,
    nextStatus: OrderStatus,
    description?: string | null,
    location?: string | null,
    req?: Request
  ) {
    let previousStatus: OrderStatus | undefined;
    let cancelledEscrowCount = 0;
    let generatedHandoverId: string | null = null;

    const updatedOrder = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({
        where: { id: orderId },
        include: { produce: { select: { managedByFpoId: true } } },
      });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');

      previousStatus = currentOrder.status;

      const isDelegatedFpo =
        actorRole === Role.FPO && currentOrder.produce?.managedByFpoId === actorId;

      validateOrderTransition({
        fulfillmentMode: currentOrder.fulfillmentMode,
        currentStatus: currentOrder.status,
        nextStatus,
        actorId: isDelegatedFpo ? currentOrder.supplierId : actorId,
        actorRole,
        buyerId: currentOrder.buyerId,
        supplierId: currentOrder.supplierId,
      });

      let cancellationFeePaise = currentOrder.cancellationFeePaise;
      let cancelReason: RefundReason =
        actorRole === Role.FARMER || actorRole === Role.FPO
          ? RefundReason.FARMER_CANCEL
          : actorRole === Role.ADMIN
            ? RefundReason.ADMIN_OVERRIDE
            : RefundReason.BUYER_CANCEL;

      if (
        nextStatus === OrderStatus.CANCELLED &&
        currentOrder.fulfillmentMode === FulfillmentMode.ROUTE_PICKUP &&
        currentOrder.buyerId === actorId &&
        currentOrder.pickupWindowStart
      ) {
        const grossPaise = calculateOrderGrossPaise(
          currentOrder.agreedPrice,
          currentOrder.agreedQuantity
        );
        const msUntilPickup = currentOrder.pickupWindowStart.getTime() - Date.now();
        if (msUntilPickup < 2 * 3600_000) {
          cancelReason = RefundReason.TRAVELLER_LATE_CANCEL;
          cancellationFeePaise = calculatePolicyCancellationSplit(grossPaise, 'LATE_CANCEL').cancellationFeePaise;
        } else {
          cancelReason = RefundReason.TRAVELLER_FREE_CANCEL;
          cancellationFeePaise = 0;
        }
      } else if (nextStatus === OrderStatus.CANCELLED && currentOrder.fulfillmentMode === FulfillmentMode.ROUTE_PICKUP && currentOrder.buyerId === actorId) {
        cancelReason = RefundReason.TRAVELLER_FREE_CANCEL;
        cancellationFeePaise = 0;
      }

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus, cancellationFeePaise },
      });

      if (
        currentOrder.fulfillmentMode === FulfillmentMode.ROUTE_PICKUP &&
        (nextStatus === OrderStatus.READY_FOR_PICKUP || nextStatus === OrderStatus.CONFIRMED)
      ) {
        const handoverRes = await handoverService.ensureHandoverRecordInTx(tx, orderId);
        if (handoverRes.created) {
          generatedHandoverId = handoverRes.record.id;
        }
      }

      await tx.orderEvent.create({
        data: {
          orderId,
          status: nextStatus,
          description: (description && description.trim()) || `Status updated to ${nextStatus}`,
          location: location && location.trim() ? location.trim() : null,
        },
      });

      if (nextStatus === OrderStatus.CANCELLED) {
        await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${currentOrder.produceId} FOR UPDATE`;
        const produce = await tx.produce.findUnique({ where: { id: currentOrder.produceId } });
        if (produce) {
          await tx.produce.update({
            where: { id: produce.id },
            data: {
              quantity: roundQuantity(produce.quantity + currentOrder.agreedQuantity),
              status: ProduceStatus.AVAILABLE,
            },
          });
        }

        if (currentOrder.pickupSlotId) {
          await tx.$queryRaw`SELECT "id" FROM "PickupSlot" WHERE "id" = ${currentOrder.pickupSlotId} FOR UPDATE`;
          await tx.pickupSlot.updateMany({
            where: { id: currentOrder.pickupSlotId, bookedCount: { gt: 0 } },
            data: { bookedCount: { decrement: 1 } },
          });
        }

        if (currentOrder.requirementId) {
          await tx.$queryRaw`SELECT "id" FROM "Requirement" WHERE "id" = ${currentOrder.requirementId} FOR UPDATE`;
          const linkedReq = await tx.requirement.findUnique({ where: { id: currentOrder.requirementId } });
          if (linkedReq && linkedReq.status !== RequirementStatus.CANCELLED) {
            await tx.requirement.update({
              where: { id: linkedReq.id },
              data: {
                quantity: roundQuantity(linkedReq.quantity + currentOrder.agreedQuantity),
                status: RequirementStatus.OPEN,
              },
            });
          }
        }

        cancelledEscrowCount = await escrowService.cancelOrderEscrowInTx(tx, orderId, {
          reason: cancelReason,
          cancellationFeePaise,
          actorId,
          notes: (description && description.trim()) || undefined,
        });
      }

      return updated;
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.ORDER_STATUS_CHANGED,
      entityType: 'Order',
      entityId: orderId,
      metadata: { from: previousStatus, to: nextStatus },
      req,
    });

    if (generatedHandoverId) {
      await auditService.record({
        actorId,
        actorRole,
        action: AuditAction.HANDOVER_OTP_GENERATED,
        entityType: 'HandoverRecord',
        entityId: generatedHandoverId,
        metadata: { orderId },
        req,
      });
    }

    if (cancelledEscrowCount > 0) {
      await auditService.record({
        actorId,
        actorRole,
        action: AuditAction.ESCROW_CANCELLED,
        entityType: 'Order',
        entityId: orderId,
        metadata: { cancelledEntries: cancelledEscrowCount },
        req,
      });
    }

    await enqueueNotification({
      type: 'ORDER_STATUS_CHANGED',
      orderId,
      status: nextStatus,
      recipientId: updatedOrder.buyerId,
      message: `Order ${orderId} transitioned to ${nextStatus}`,
    });

    if (nextStatus === OrderStatus.DELIVERED || nextStatus === OrderStatus.PICKED_UP) {
      void analyticsService.trackEvent({
        eventName: 'order_completed',
        userId: actorId,
        role: actorRole,
        entityType: 'Order',
        entityId: orderId,
        properties: { status: nextStatus },
        requestId: (req as any)?.id ? String((req as any).id) : null,
      });
      void forecastingService.recordCompletedOrderPricePoint(orderId);
    }

    return updatedOrder;
  }

  async getEvents(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.buyerId !== userId && order.supplierId !== userId && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    return await prisma.orderEvent.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getLatestPayment(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        payments: {
          include: { refunds: { orderBy: { createdAt: 'desc' } } },
          orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }],
        },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.buyerId !== userId && order.supplierId !== userId && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    return order.payments[0] || null;
  }

  async getEscrowEntries(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { escrowEntries: { orderBy: { createdAt: 'desc' } } },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.buyerId !== userId && order.supplierId !== userId && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    return order.escrowEntries;
  }
}

export const ordersService = new OrdersService();
