import { prisma } from '../prismaClient';
import { MockPaymentProvider } from './mockPaymentProvider';

const provider = new MockPaymentProvider();
const orderPaymentLocks = new Map<string, Promise<unknown>>();

function withOrderLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
  const prev = orderPaymentLocks.get(orderId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.then(
    () => {
      if (orderPaymentLocks.get(orderId) === cleanup) {
        orderPaymentLocks.delete(orderId);
      }
    },
    () => {
      if (orderPaymentLocks.get(orderId) === cleanup) {
        orderPaymentLocks.delete(orderId);
      }
    }
  );
  orderPaymentLocks.set(orderId, cleanup);
  return next;
}

export class PaymentService {
  /**
   * Initializes a payment intent securely on the backend.
   */
  async createPayment(orderId: string, buyerId: string, idempotencyKey: string) {
    return withOrderLock(orderId, async () => {
      // 1. Validate order and check ownership
      const order = await prisma.order.findUnique({ where: { id: orderId } });

      if (!order) {
        throw new Error('ORDER_NOT_FOUND');
      }

      if (order.buyerId !== buyerId) {
        throw new Error('UNAUTHORIZED_BUYER');
      }

      if (order.status === 'CANCELLED') {
        throw new Error('ORDER_CANCELLED');
      }

      // 2. Check idempotency key FIRST so cross-order key reuse always throws IDEMPOTENCY_MISMATCH
      const existingPaymentByKey = await prisma.payment.findUnique({ where: { idempotencyKey } });
      if (existingPaymentByKey) {
        if (existingPaymentByKey.orderId !== orderId || existingPaymentByKey.buyerId !== buyerId) {
          throw new Error('IDEMPOTENCY_MISMATCH');
        }
        return existingPaymentByKey;
      }

      // 3. Check if an active/successful payment already exists for this order
      const existingPaymentForOrder = await prisma.payment.findFirst({
        where: { orderId, status: { in: ['PENDING', 'AUTHORIZED', 'CAPTURED'] } },
        orderBy: { createdAt: 'desc' }
      });

      if (existingPaymentForOrder) {
        return existingPaymentForOrder;
      }

      // 4. Calculate amount strictly from server-side order data. No client input trusted.
      const amountInPaise = Math.round(order.agreedPrice * order.agreedQuantity * 100);

      // 5. Call Mock Provider
      const intent = await provider.createPaymentIntent(amountInPaise, 'INR', idempotencyKey);

      // 6. Atomically re-check and record the transaction in the database
      try {
        return await prisma.$transaction(async (tx) => {
          const currentOrder = await tx.order.findUnique({ where: { id: orderId } });
          if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
          if (currentOrder.status === 'CANCELLED') throw new Error('ORDER_CANCELLED');

          const keyInTx = await tx.payment.findUnique({ where: { idempotencyKey } });
          if (keyInTx) {
            if (keyInTx.orderId !== orderId || keyInTx.buyerId !== buyerId) {
              throw new Error('IDEMPOTENCY_MISMATCH');
            }
            return keyInTx;
          }

          const activeInTx = await tx.payment.findFirst({
            where: { orderId, status: { in: ['PENDING', 'AUTHORIZED', 'CAPTURED'] } },
            orderBy: { createdAt: 'desc' }
          });
          if (activeInTx) {
            return activeInTx;
          }

          return await tx.payment.create({
            data: {
              orderId,
              buyerId,
              amount: amountInPaise,
              currency: 'INR',
              status: intent.status,
              provider: 'MOCK_PROVIDER',
              providerTxId: intent.providerTxId,
              idempotencyKey,
            }
          });
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const raceByKey = await prisma.payment.findUnique({ where: { idempotencyKey } });
          if (raceByKey) {
            if (raceByKey.orderId !== orderId || raceByKey.buyerId !== buyerId) {
              throw new Error('IDEMPOTENCY_MISMATCH');
            }
            return raceByKey;
          }
          throw new Error('CONCURRENT_PAYMENT_CONFLICT');
        }
        throw err;
      }
    });
  }

  /**
   * Simulates a webhook delivery or a client-driven success confirmation.
   * In production, this would be a verified webhook from the payment provider.
   */
  async simulatePaymentResult(paymentId: string, success: boolean) {
    return await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });

      if (!payment) throw new Error('PAYMENT_NOT_FOUND');

      if (payment.order.status === 'CANCELLED') {
        throw new Error('ORDER_CANCELLED');
      }

      if (['CAPTURED', 'REFUNDED', 'CANCELLED', 'FAILED'].includes(payment.status)) {
        throw new Error('PAYMENT_ALREADY_PROCESSED');
      }

      const newStatus = success ? 'CAPTURED' : 'FAILED';
      const completedAt = success ? new Date() : null;
      const failureReason = success ? null : 'Simulated mock failure';

      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: newStatus,
          completedAt,
          failureReason
        }
      });

      await tx.orderEvent.create({
        data: {
          orderId: payment.orderId,
          status: payment.order.status,
          description: `Payment ${success ? 'captured successfully' : 'failed'}`,
          location: 'System'
        }
      });

      return updatedPayment;
    });
  }
}
