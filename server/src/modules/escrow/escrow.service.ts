import { Request } from 'express';
import { AuditAction, EscrowEntryType, FulfillmentMode, OrderStatus, PaymentStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';

export class EscrowService {
  async lockFunds(paymentId: string, buyerId: string, idempotencyKey: string, req?: Request) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '' || idempotencyKey.length > 100) {
      throw new Error('INVALID_IDEMPOTENCY_KEY');
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });

    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    if (payment.buyerId !== buyerId) throw new Error('UNAUTHORIZED_BUYER');

    const existingEntryByKey = await prisma.escrowLedger.findUnique({ where: { idempotencyKey } });
    if (existingEntryByKey) {
      if (existingEntryByKey.paymentId !== paymentId || existingEntryByKey.entryType !== EscrowEntryType.ESCROW_LOCKED) {
        throw new Error('IDEMPOTENCY_MISMATCH');
      }
      return existingEntryByKey;
    }

    const existingLock = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: EscrowEntryType.ESCROW_LOCKED },
    });
    if (existingLock) throw new Error('PAYMENT_ALREADY_LOCKED');

    if (payment.status !== PaymentStatus.CAPTURED) throw new Error('PAYMENT_NOT_CAPTURED');
    if (payment.order.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');

    const entry = await prisma.$transaction(async tx => {
      const currentPayment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
      if (!currentPayment) throw new Error('PAYMENT_NOT_FOUND');
      if (currentPayment.order.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');
      if (currentPayment.status !== PaymentStatus.CAPTURED) throw new Error('PAYMENT_NOT_CAPTURED');

      const existing = await tx.escrowLedger.findFirst({
        where: { paymentId, entryType: EscrowEntryType.ESCROW_LOCKED },
      });
      if (existing) throw new Error('PAYMENT_ALREADY_LOCKED');

      const locked = await tx.escrowLedger.create({
        data: {
          orderId: currentPayment.orderId,
          paymentId: currentPayment.id,
          buyerId: currentPayment.buyerId,
          supplierId: currentPayment.order.supplierId,
          entryType: EscrowEntryType.ESCROW_LOCKED,
          amount: currentPayment.amount,
          currency: currentPayment.currency,
          direction: 'CREDIT',
          idempotencyKey,
          description: 'Simulated Escrow Lock - No real funds',
        },
      });

      // Automatically confirm a RESERVED route-pickup order once funds are locked in escrow
      if (
        currentPayment.order.fulfillmentMode === FulfillmentMode.ROUTE_PICKUP &&
        currentPayment.order.status === OrderStatus.RESERVED
      ) {
        await tx.order.update({
          where: { id: currentPayment.orderId },
          data: { status: OrderStatus.CONFIRMED },
        });
        await tx.orderEvent.create({
          data: {
            orderId: currentPayment.orderId,
            status: OrderStatus.CONFIRMED,
            description: 'Escrow locked — Route-pickup booking confirmed',
            location: 'System',
          },
        });
      }

      return locked;
    });

    await auditService.record({
      actorId: buyerId,
      actorRole: req?.user?.role || Role.BUYER,
      action: AuditAction.ESCROW_LOCKED,
      entityType: 'EscrowLedger',
      entityId: entry.id,
      metadata: { orderId: entry.orderId, paymentId: entry.paymentId, amount: entry.amount },
      req,
    });

    return entry;
  }

  async releaseFunds(paymentId: string, requestorId: string, requestorRole: string, idempotencyKey: string, req?: Request) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '' || idempotencyKey.length > 100) {
      throw new Error('INVALID_IDEMPOTENCY_KEY');
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });

    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    if (requestorRole !== Role.ADMIN) throw new Error('UNAUTHORIZED_RELEASE');

    const existingEntryByKey = await prisma.escrowLedger.findUnique({ where: { idempotencyKey } });
    if (existingEntryByKey) {
      if (existingEntryByKey.paymentId !== paymentId || existingEntryByKey.entryType !== EscrowEntryType.ESCROW_RELEASED) {
        throw new Error('IDEMPOTENCY_MISMATCH');
      }
      return existingEntryByKey;
    }

    const lockEntry = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: EscrowEntryType.ESCROW_LOCKED },
    });
    if (!lockEntry) throw new Error('ESCROW_NOT_LOCKED');

    const releaseEntry = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: EscrowEntryType.ESCROW_RELEASED },
    });
    if (releaseEntry) throw new Error('ESCROW_ALREADY_RELEASED');

    if (payment.status !== PaymentStatus.CAPTURED) throw new Error('PAYMENT_NOT_CAPTURED');
    if (payment.order.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');
    if (payment.order.status !== OrderStatus.DELIVERED && payment.order.status !== OrderStatus.PICKED_UP) {
      throw new Error('ORDER_NOT_DELIVERED');
    }

    const entry = await prisma.$transaction(async tx => {
      const currentOrder = await tx.order.findUnique({ where: { id: payment.orderId } });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
      if (currentOrder.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');
      if (currentOrder.status !== OrderStatus.DELIVERED && currentOrder.status !== OrderStatus.PICKED_UP) {
        throw new Error('ORDER_NOT_DELIVERED');
      }

      const existingRelease = await tx.escrowLedger.findFirst({
        where: { paymentId, entryType: EscrowEntryType.ESCROW_RELEASED },
      });
      if (existingRelease) throw new Error('ESCROW_ALREADY_RELEASED');

      const existingCancel = await tx.escrowLedger.findFirst({
        where: { paymentId, entryType: EscrowEntryType.ESCROW_CANCELLED },
      });
      if (existingCancel) throw new Error('ORDER_CANCELLED');

      return await tx.escrowLedger.create({
        data: {
          orderId: payment.orderId,
          paymentId: payment.id,
          buyerId: payment.buyerId,
          supplierId: payment.order.supplierId,
          entryType: EscrowEntryType.ESCROW_RELEASED,
          amount: lockEntry.amount,
          currency: lockEntry.currency,
          direction: 'DEBIT',
          idempotencyKey,
          description: 'Simulated Escrow Release - No real funds transferred',
        },
      });
    });

    await auditService.record({
      actorId: requestorId,
      actorRole: Role.ADMIN,
      action: AuditAction.ESCROW_RELEASED,
      entityType: 'EscrowLedger',
      entityId: entry.id,
      metadata: { orderId: entry.orderId, paymentId: entry.paymentId, amount: entry.amount },
      req,
    });

    return entry;
  }

  async cancelOrderEscrowInTx(tx: Prisma.TransactionClient, orderId: string): Promise<number> {
    await tx.payment.updateMany({
      where: { orderId, status: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED] } },
      data: { status: PaymentStatus.CANCELLED },
    });

    const lockedEscrows = await tx.escrowLedger.findMany({
      where: { orderId, entryType: EscrowEntryType.ESCROW_LOCKED },
    });

    let createdCancelCount = 0;
    for (const lockedEscrow of lockedEscrows) {
      const hasRelease = await tx.escrowLedger.findFirst({
        where: { paymentId: lockedEscrow.paymentId, entryType: EscrowEntryType.ESCROW_RELEASED },
      });
      const hasCancel = await tx.escrowLedger.findFirst({
        where: { paymentId: lockedEscrow.paymentId, entryType: EscrowEntryType.ESCROW_CANCELLED },
      });

      if (!hasRelease && !hasCancel) {
        await tx.escrowLedger.create({
          data: {
            orderId,
            paymentId: lockedEscrow.paymentId,
            buyerId: lockedEscrow.buyerId,
            supplierId: lockedEscrow.supplierId,
            entryType: EscrowEntryType.ESCROW_CANCELLED,
            amount: lockedEscrow.amount,
            currency: lockedEscrow.currency,
            direction: 'DEBIT',
            idempotencyKey: `cancel-escrow-${orderId}-${lockedEscrow.paymentId}`,
            description: 'Simulated Escrow Refund - Order cancelled',
          },
        });
        createdCancelCount += 1;
      }
    }

    await tx.payment.updateMany({
      where: { orderId, status: PaymentStatus.CAPTURED },
      data: { status: PaymentStatus.REFUNDED },
    });

    return createdCancelCount;
  }
}

export const escrowService = new EscrowService();
