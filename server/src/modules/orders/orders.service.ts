import { Request } from 'express';
import { AuditAction, OrderStatus, ProduceStatus, RequirementStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { EscrowService } from '../escrow/escrow.service';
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
        produce: { select: { crop: true, unit: true, managedByFpoId: true } },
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
        produce: { select: { crop: true, unit: true, managedByFpoId: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async getById(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { id: true, name: true, email: true, location: true } },
        supplier: { select: { id: true, name: true, email: true, location: true } },
        produce: true,
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.buyerId !== userId && order.supplierId !== userId && role !== Role.ADMIN) {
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
    const order = await prisma.$transaction(async tx => {
      const produce = await tx.produce.findUnique({ where: { id: produceId } });
      if (!produce) throw new Error('PRODUCE_NOT_FOUND');
      if (produce.status !== ProduceStatus.AVAILABLE) throw new Error('PRODUCE_UNAVAILABLE');
      if (produce.quantity < orderQty) throw new Error('INSUFFICIENT_INVENTORY');
      const effectiveMin = Math.min(produce.minOrderQty, produce.quantity);
      if (orderQty < effectiveMin) throw new Error('ORDER_BELOW_MIN_QTY');
      if (produce.maxOrderQty !== null && orderQty > produce.maxOrderQty) {
        throw new Error('ORDER_ABOVE_MAX_QTY');
      }

      if (requirementId) {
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

      await tx.produce.update({
        where: { id: produceId },
        data: {
          quantity: newQuantity,
          status: newProduceStatus,
        },
      });

      return await tx.order.create({
        data: {
          produceId,
          requirementId: requirementId || null,
          buyerId,
          supplierId: produce.supplierId,
          agreedQuantity: orderQty,
          agreedPrice: produce.expectedPrice,
          status: OrderStatus.PENDING,
          events: {
            create: [
              {
                status: OrderStatus.PENDING,
                description: 'Order placed by buyer',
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

    const updatedOrder = await prisma.$transaction(async tx => {
      const currentOrder = await tx.order.findUnique({
        where: { id: orderId },
        include: { produce: { select: { managedByFpoId: true } } },
      });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');

      previousStatus = currentOrder.status;

      const isDelegatedFpo =
        actorRole === Role.FPO && currentOrder.produce?.managedByFpoId === actorId;

      validateOrderTransition({
        currentStatus: currentOrder.status,
        nextStatus,
        actorId: isDelegatedFpo ? currentOrder.supplierId : actorId,
        actorRole,
        buyerId: currentOrder.buyerId,
        supplierId: currentOrder.supplierId,
      });

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status: nextStatus },
      });

      await tx.orderEvent.create({
        data: {
          orderId,
          status: nextStatus,
          description: (description && description.trim()) || `Status updated to ${nextStatus}`,
          location: location && location.trim() ? location.trim() : null,
        },
      });

      if (nextStatus === OrderStatus.CANCELLED) {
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

        if (currentOrder.requirementId) {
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

        cancelledEscrowCount = await escrowService.cancelOrderEscrowInTx(tx, orderId);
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
      include: { payments: { orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }] } },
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
