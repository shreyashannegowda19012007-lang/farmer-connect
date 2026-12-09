import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  ProduceStatus,
  ReservationStatus,
  Role,
  StandingOrderCadence,
  StandingOrderStatus,
} from '@prisma/client';
import { prisma, prismaRead } from '../../infra/prisma';
import { acquireLockWithWait, releaseLock } from '../../infra/redis';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { resolveBulkDiscountPricing } from '../payments/feeCalculator';
import {
  isNonEmptyString,
  isPositiveFiniteNumber,
  isValidUUID,
  normalizeCrop,
  normalizeGrade,
  roundQuantity,
} from '../../utils/validation';

function computeNextRunDate(fromDate: Date, cadence: StandingOrderCadence): Date {
  const days =
    cadence === StandingOrderCadence.WEEKLY
      ? 7
      : cadence === StandingOrderCadence.BIWEEKLY
        ? 14
        : 30;
  return new Date(fromDate.getTime() + days * 86400_000);
}

export class StandingOrdersService {
  async createStandingOrder(
    buyerId: string,
    input: {
      supplierId?: string;
      produceId?: string;
      crop: string;
      qualityGrade: string;
      quantityPerCycle: number;
      maxPricePaisePerKg: number;
      cadence: StandingOrderCadence;
      deliveryLocation: string;
      corridorCode?: string;
      nextRunAt?: Date;
    },
    req?: Request
  ) {
    if (!isNonEmptyString(input.crop) || !isNonEmptyString(input.qualityGrade) || !isNonEmptyString(input.deliveryLocation)) {
      throw new Error('VALIDATION:crop, qualityGrade, and deliveryLocation are required');
    }
    if (!isPositiveFiniteNumber(input.quantityPerCycle)) {
      throw new Error('VALIDATION:quantityPerCycle must be a positive number');
    }
    if (!Number.isInteger(input.maxPricePaisePerKg) || input.maxPricePaisePerKg <= 0) {
      throw new Error('VALIDATION:maxPricePaisePerKg must be a positive integer');
    }
    if (!Object.values(StandingOrderCadence).includes(input.cadence)) {
      throw new Error('VALIDATION:cadence must be WEEKLY, BIWEEKLY, or MONTHLY');
    }

    let resolvedSupplierId = input.supplierId?.trim();
    if (input.produceId) {
      if (!isValidUUID(input.produceId)) throw new Error('VALIDATION:Invalid produceId');
      const prod = await prisma.produce.findUnique({ where: { id: input.produceId } });
      if (!prod) throw new Error('PRODUCE_NOT_FOUND');
      resolvedSupplierId = resolvedSupplierId || prod.supplierId;
    }

    if (!resolvedSupplierId || !isValidUUID(resolvedSupplierId)) {
      throw new Error('VALIDATION:Valid supplierId or produceId is required');
    }

    const supplier = await prisma.user.findUnique({ where: { id: resolvedSupplierId } });
    if (!supplier || (supplier.role !== Role.FARMER && supplier.role !== Role.FPO)) {
      throw new Error('SUPPLIER_NOT_FOUND');
    }

    const created = await prisma.b2bStandingOrder.create({
      data: {
        buyerId,
        supplierId: resolvedSupplierId,
        produceId: input.produceId || null,
        crop: input.crop.trim(),
        qualityGrade: input.qualityGrade.trim(),
        quantityPerCycle: roundQuantity(input.quantityPerCycle),
        maxPricePaisePerKg: input.maxPricePaisePerKg,
        cadence: input.cadence,
        deliveryLocation: input.deliveryLocation.trim(),
        corridorCode: input.corridorCode?.trim() ? input.corridorCode.trim().toUpperCase() : null,
        status: StandingOrderStatus.ACTIVE,
        nextRunAt: input.nextRunAt ?? new Date(),
      },
      include: {
        buyer: { select: { id: true, name: true, location: true } },
        supplier: { select: { id: true, name: true, location: true, verificationStatus: true } },
        produce: { select: { id: true, crop: true, quantity: true, expectedPrice: true, bulkDiscountTiers: true } },
      },
    });

    await auditService.record({
      actorId: buyerId,
      actorRole: Role.BUYER,
      action: AuditAction.STANDING_ORDER_CREATED,
      entityType: 'B2bStandingOrder',
      entityId: created.id,
      metadata: {
        supplierId: resolvedSupplierId,
        crop: created.crop,
        quantityPerCycle: created.quantityPerCycle,
        cadence: created.cadence,
        maxPricePaisePerKg: created.maxPricePaisePerKg,
      },
      req,
    });

    return created;
  }

  async listMine(userId: string, role: Role) {
    const whereClause =
      role === Role.ADMIN
        ? {}
        : role === Role.BUYER
          ? { buyerId: userId }
          : {
              OR: [{ supplierId: userId }, { produce: { managedByFpoId: userId } }],
            };

    return await prismaRead.b2bStandingOrder.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { id: true, name: true, location: true } },
        supplier: { select: { id: true, name: true, location: true, verificationStatus: true } },
        produce: {
          select: {
            id: true,
            crop: true,
            quantity: true,
            expectedPrice: true,
            bulkDiscountTiers: true,
            status: true,
          },
        },
      },
    });
  }

  async updateStandingOrderStatus(
    id: string,
    actorId: string,
    actorRole: Role,
    nextStatus: StandingOrderStatus,
    req?: Request
  ) {
    if (!Object.values(StandingOrderStatus).includes(nextStatus)) {
      throw new Error('VALIDATION:Invalid standing order status');
    }
    const existing = await prisma.b2bStandingOrder.findUnique({ where: { id } });
    if (!existing) throw new Error('STANDING_ORDER_NOT_FOUND');
    if (existing.buyerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const updated = await prisma.b2bStandingOrder.update({
      where: { id },
      data: { status: nextStatus },
      include: {
        buyer: { select: { id: true, name: true, location: true } },
        supplier: { select: { id: true, name: true, location: true, verificationStatus: true } },
        produce: { select: { id: true, crop: true, quantity: true, expectedPrice: true, bulkDiscountTiers: true } },
      },
    });

    if (nextStatus === StandingOrderStatus.CANCELLED) {
      await auditService.record({
        actorId,
        actorRole,
        action: AuditAction.STANDING_ORDER_CANCELLED,
        entityType: 'B2bStandingOrder',
        entityId: updated.id,
        metadata: { previousStatus: existing.status },
        req,
      });
    }

    return updated;
  }

  async executeCycle(
    id: string,
    actorId: string,
    actorRole: Role | 'SYSTEM',
    req?: Request
  ) {
    const standing = await prisma.b2bStandingOrder.findUnique({
      where: { id },
      include: { buyer: { select: { id: true, name: true } } },
    });
    if (!standing) throw new Error('STANDING_ORDER_NOT_FOUND');
    if (actorRole !== 'SYSTEM' && actorRole !== Role.ADMIN && standing.buyerId !== actorId) {
      throw new Error('FORBIDDEN');
    }
    if (standing.status !== StandingOrderStatus.ACTIVE) {
      throw new Error('VALIDATION:Standing order must be ACTIVE to execute');
    }

    // Resolve target Produce on shared supply pool
    let candidateProduce = standing.produceId
      ? await prisma.produce.findUnique({ where: { id: standing.produceId } })
      : null;

    if (!candidateProduce || candidateProduce.status !== ProduceStatus.AVAILABLE || candidateProduce.quantity < standing.quantityPerCycle) {
      const supplierProduce = await prisma.produce.findMany({
        where: {
          supplierId: standing.supplierId,
          status: ProduceStatus.AVAILABLE,
          quantity: { gte: standing.quantityPerCycle },
        },
        orderBy: { createdAt: 'asc' },
      });
      candidateProduce =
        supplierProduce.find(
          p =>
            normalizeCrop(p.crop) === normalizeCrop(standing.crop) &&
            normalizeGrade(p.qualityGrade) === normalizeGrade(standing.qualityGrade)
        ) || null;
    }

    if (!candidateProduce) {
      throw new Error('INSUFFICIENT_INVENTORY');
    }

    const produceId = candidateProduce.id;
    const standingLockToken = await acquireLockWithWait(`standing-order:${id}`, 8000, 2000);
    if (!standingLockToken) {
      throw new Error('CONCURRENT_LOCK_BUSY');
    }
    const lockToken = await acquireLockWithWait(`produce-stock:${produceId}`, 8000, 2000);
    if (!lockToken) {
      await releaseLock(`standing-order:${id}`, standingLockToken);
      throw new Error('CONCURRENT_LOCK_BUSY');
    }
    try {
      const result = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM "B2bStandingOrder" WHERE "id" = ${id} FOR UPDATE`;
        const lockedStanding = await tx.b2bStandingOrder.findUnique({ where: { id } });
        if (!lockedStanding || lockedStanding.status !== StandingOrderStatus.ACTIVE) {
          throw new Error('VALIDATION:Standing order must be ACTIVE to execute');
        }
        if (actorRole === 'SYSTEM' && lockedStanding.nextRunAt > new Date()) {
          throw new Error('ALREADY_EXECUTED_FOR_CYCLE');
        }

        await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${produceId} FOR UPDATE`;
        const produce = await tx.produce.findUnique({ where: { id: produceId } });
        if (!produce || produce.status !== ProduceStatus.AVAILABLE) {
          throw new Error('INSUFFICIENT_INVENTORY');
        }

        const activeReservedAgg = await tx.stockReservation.aggregate({
          where: {
            produceId,
            status: ReservationStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
          _sum: { quantity: true },
        });
        const bookableQty = roundQuantity(produce.quantity - (activeReservedAgg._sum.quantity ?? 0));
        if (bookableQty < standing.quantityPerCycle) {
          throw new Error('INSUFFICIENT_INVENTORY');
        }

        const pricing = resolveBulkDiscountPricing({
          baseUnitPriceInr: produce.expectedPrice,
          quantity: standing.quantityPerCycle,
          bulkDiscountTiers: produce.bulkDiscountTiers,
        });

        if (pricing.effectiveUnitPaise > standing.maxPricePaisePerKg) {
          throw new Error('PRICE_ABOVE_CAP');
        }

        const newQty = roundQuantity(produce.quantity - standing.quantityPerCycle);
        await tx.produce.update({
          where: { id: produceId },
          data: {
            quantity: newQty,
            status: newQty === 0 ? ProduceStatus.SOLD : ProduceStatus.AVAILABLE,
          },
        });

        const cycleNum = standing.totalCyclesExecuted + 1;
        const order = await tx.order.create({
          data: {
            produceId,
            fulfillmentMode: FulfillmentMode.B2B_DELIVERY,
            buyerId: standing.buyerId,
            supplierId: produce.supplierId,
            agreedQuantity: standing.quantityPerCycle,
            agreedPrice: pricing.effectiveUnitPriceInr,
            status: OrderStatus.PENDING,
            events: {
              create: [
                {
                  status: OrderStatus.PENDING,
                  description:
                    pricing.discountBps > 0
                      ? `B2B Standing Order Cycle #${cycleNum} (${(pricing.discountBps / 100).toFixed(1)}% bulk tier discount applied)`
                      : `B2B Standing Order Cycle #${cycleNum} placed`,
                  location: standing.deliveryLocation,
                },
              ],
            },
          },
          include: {
            produce: { select: { crop: true, unit: true, bulkDiscountTiers: true } },
            events: true,
          },
        });

        const now = new Date();
        const updatedStanding = await tx.b2bStandingOrder.update({
          where: { id: standing.id },
          data: {
            lastRunAt: now,
            nextRunAt: computeNextRunDate(now, standing.cadence),
            totalCyclesExecuted: cycleNum,
            produceId,
          },
        });

        return { order, standingOrder: updatedStanding, pricing };
      });

      await auditService.record({
        actorId: actorRole === 'SYSTEM' ? standing.buyerId : actorId,
        actorRole: actorRole === 'SYSTEM' ? Role.ADMIN : actorRole,
        action: AuditAction.STANDING_ORDER_EXECUTED,
        entityType: 'B2bStandingOrder',
        entityId: standing.id,
        metadata: {
          orderId: result.order.id,
          produceId,
          quantity: standing.quantityPerCycle,
          effectiveUnitPaise: result.pricing.effectiveUnitPaise,
          discountBps: result.pricing.discountBps,
          cycleNumber: result.standingOrder.totalCyclesExecuted,
        },
        req,
      });

      void analyticsService.trackEvent({
        eventName: 'standing_order_executed',
        userId: standing.buyerId,
        role: Role.BUYER,
        corridorCode: standing.corridorCode,
        entityType: 'Order',
        entityId: result.order.id,
        properties: {
          standingOrderId: standing.id,
          discountBps: result.pricing.discountBps,
          grossAmountPaise: result.pricing.grossAmountPaise,
        },
      });

      await enqueueNotification({
        type: 'ORDER_CREATED',
        orderId: result.order.id,
        recipientId: result.order.supplierId,
        message: `Recurring B2B Standing Order Cycle #${result.standingOrder.totalCyclesExecuted}: ${standing.quantityPerCycle} kg ${standing.crop}`,
      });

      return result;
    } finally {
      if (lockToken) {
        await releaseLock(`produce-stock:${produceId}`, lockToken);
      }
      await releaseLock(`standing-order:${id}`, standingLockToken);
    }
  }

  async runDueStandingOrders() {
    const due = await prisma.b2bStandingOrder.findMany({
      where: {
        status: StandingOrderStatus.ACTIVE,
        nextRunAt: { lte: new Date() },
      },
      orderBy: { nextRunAt: 'asc' },
      take: 50,
    });

    let executedCount = 0;
    let skippedCount = 0;
    const results: Array<{ standingOrderId: string; status: 'EXECUTED' | 'SKIPPED'; orderId?: string; reason?: string }> = [];

    for (const s of due) {
      try {
        const res = await this.executeCycle(s.id, s.buyerId, 'SYSTEM');
        executedCount += 1;
        results.push({ standingOrderId: s.id, status: 'EXECUTED', orderId: res.order.id });
      } catch (err: any) {
        skippedCount += 1;
        const reason = String(err?.message || 'SKIPPED');
        results.push({ standingOrderId: s.id, status: 'SKIPPED', reason });
        if (reason === 'INSUFFICIENT_INVENTORY' || reason === 'PRICE_ABOVE_CAP') {
          await enqueueNotification({
            type: 'ORDER_STATUS_CHANGED',
            recipientId: s.buyerId,
            title: 'Standing Order Cycle Skipped',
            message: `Standing order for ${s.crop} (${s.quantityPerCycle} kg) skipped (${reason}). Will retry on next run.`,
          });
        }
      }
    }

    return { checkedCount: due.length, executedCount, skippedCount, results };
  }
}

export const standingOrdersService = new StandingOrdersService();
