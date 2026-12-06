import { Prisma } from '@prisma/client';
import { prisma } from '../prismaClient';

export class EscrowService {
  async lockFunds(paymentId: string, buyerId: string, idempotencyKey: string) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '' || idempotencyKey.length > 100) {
      throw new Error('INVALID_IDEMPOTENCY_KEY');
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true }
    });

    if (!payment) {
      throw new Error('PAYMENT_NOT_FOUND');
    }

    if (payment.buyerId !== buyerId) {
      throw new Error('UNAUTHORIZED_BUYER');
    }

    // Check for global idempotency reuse
    const existingEntryByKey = await prisma.escrowLedger.findUnique({
      where: { idempotencyKey }
    });

    if (existingEntryByKey) {
      if (existingEntryByKey.paymentId !== paymentId || existingEntryByKey.entryType !== 'ESCROW_LOCKED') {
        throw new Error('IDEMPOTENCY_MISMATCH');
      }
      return existingEntryByKey;
    }

    const existingLock = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: 'ESCROW_LOCKED' }
    });

    if (existingLock) {
      throw new Error('PAYMENT_ALREADY_LOCKED');
    }

    if (payment.status !== 'CAPTURED') {
      throw new Error('PAYMENT_NOT_CAPTURED');
    }

    if (payment.order.status === 'CANCELLED') {
      throw new Error('ORDER_CANCELLED');
    }

    return await prisma.$transaction(async (tx) => {
      const currentPayment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
      if (!currentPayment) throw new Error('PAYMENT_NOT_FOUND');
      if (currentPayment.order.status === 'CANCELLED') throw new Error('ORDER_CANCELLED');
      if (currentPayment.status !== 'CAPTURED') throw new Error('PAYMENT_NOT_CAPTURED');

      const existing = await tx.escrowLedger.findFirst({ where: { paymentId, entryType: 'ESCROW_LOCKED' } });
      if (existing) throw new Error('PAYMENT_ALREADY_LOCKED');

      return await tx.escrowLedger.create({
        data: {
          orderId: currentPayment.orderId,
          paymentId: currentPayment.id,
          buyerId: currentPayment.buyerId,
          supplierId: currentPayment.order.supplierId,
          entryType: 'ESCROW_LOCKED',
          amount: currentPayment.amount,
          currency: currentPayment.currency,
          direction: 'CREDIT',
          idempotencyKey,
          description: 'Simulated Escrow Lock - No real funds'
        }
      });
    });
  }

  async releaseFunds(paymentId: string, _requestorId: string, requestorRole: string, idempotencyKey: string) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '' || idempotencyKey.length > 100) {
      throw new Error('INVALID_IDEMPOTENCY_KEY');
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true }
    });

    if (!payment) throw new Error('PAYMENT_NOT_FOUND');

    // Authorization: Only admin can trigger manually for this stage simulation
    if (requestorRole !== 'ADMIN') {
      throw new Error('UNAUTHORIZED_RELEASE');
    }

    // Check for global idempotency reuse BEFORE lockEntry check so replayed keys return 409
    const existingEntryByKey = await prisma.escrowLedger.findUnique({
      where: { idempotencyKey }
    });

    if (existingEntryByKey) {
      if (existingEntryByKey.paymentId !== paymentId || existingEntryByKey.entryType !== 'ESCROW_RELEASED') {
        throw new Error('IDEMPOTENCY_MISMATCH');
      }
      return existingEntryByKey;
    }

    // Must be ESCROW_LOCKED first
    const lockEntry = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: 'ESCROW_LOCKED' }
    });

    if (!lockEntry) {
      throw new Error('ESCROW_NOT_LOCKED');
    }

    // Check if already released
    const releaseEntry = await prisma.escrowLedger.findFirst({
      where: { paymentId, entryType: 'ESCROW_RELEASED' }
    });

    if (releaseEntry) {
      throw new Error('ESCROW_ALREADY_RELEASED');
    }

    if (payment.status !== 'CAPTURED') throw new Error('PAYMENT_NOT_CAPTURED');
    if (payment.order.status === 'CANCELLED') throw new Error('ORDER_CANCELLED');
    if (payment.order.status !== 'DELIVERED') throw new Error('ORDER_NOT_DELIVERED');

    return await prisma.$transaction(async (tx) => {
      const currentOrder = await tx.order.findUnique({ where: { id: payment.orderId } });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
      if (currentOrder.status === 'CANCELLED') throw new Error('ORDER_CANCELLED');
      if (currentOrder.status !== 'DELIVERED') throw new Error('ORDER_NOT_DELIVERED');

      const existingRelease = await tx.escrowLedger.findFirst({ where: { paymentId, entryType: 'ESCROW_RELEASED' } });
      if (existingRelease) throw new Error('ESCROW_ALREADY_RELEASED');

      const existingCancel = await tx.escrowLedger.findFirst({ where: { paymentId, entryType: 'ESCROW_CANCELLED' } });
      if (existingCancel) throw new Error('ORDER_CANCELLED');

      return await tx.escrowLedger.create({
        data: {
          orderId: payment.orderId,
          paymentId: payment.id,
          buyerId: payment.buyerId,
          supplierId: payment.order.supplierId,
          entryType: 'ESCROW_RELEASED',
          amount: lockEntry.amount,
          currency: lockEntry.currency,
          direction: 'DEBIT',
          idempotencyKey,
          description: 'Simulated Escrow Release - No real funds transferred'
        }
      });
    });
  }

  /**
   * Cancels pending/authorized payments and refunds captured payments or locked escrow
   * inside an active order cancellation database transaction.
   */
  async cancelOrderEscrowInTx(tx: Prisma.TransactionClient, orderId: string) {
    // 1. Cancel any pending or authorized payment intents
    await tx.payment.updateMany({
      where: { orderId, status: { in: ['PENDING', 'AUTHORIZED'] } },
      data: { status: 'CANCELLED' }
    });

    // 2. If escrow was locked, create an ESCROW_CANCELLED debit entry and refund the payment
    const lockedEscrows = await tx.escrowLedger.findMany({
      where: { orderId, entryType: 'ESCROW_LOCKED' }
    });

    for (const lockedEscrow of lockedEscrows) {
      const hasRelease = await tx.escrowLedger.findFirst({
        where: { paymentId: lockedEscrow.paymentId, entryType: 'ESCROW_RELEASED' }
      });
      const hasCancel = await tx.escrowLedger.findFirst({
        where: { paymentId: lockedEscrow.paymentId, entryType: 'ESCROW_CANCELLED' }
      });

      if (!hasRelease && !hasCancel) {
        await tx.escrowLedger.create({
          data: {
            orderId,
            paymentId: lockedEscrow.paymentId,
            buyerId: lockedEscrow.buyerId,
            supplierId: lockedEscrow.supplierId,
            entryType: 'ESCROW_CANCELLED',
            amount: lockedEscrow.amount,
            currency: lockedEscrow.currency,
            direction: 'DEBIT',
            idempotencyKey: `cancel-escrow-${orderId}-${lockedEscrow.paymentId}`,
            description: 'Simulated Escrow Refund - Order cancelled'
          }
        });
      }
    }

    // 3. Refund all remaining CAPTURED payments (both locked-and-cancelled and captured-without-escrow)
    await tx.payment.updateMany({
      where: { orderId, status: 'CAPTURED' },
      data: { status: 'REFUNDED' }
    });
  }
}
