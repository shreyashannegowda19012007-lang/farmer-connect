import { Request } from 'express';
import { AuditAction, OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { acquireLock, releaseLock } from '../../infra/redis';
import { auditService } from '../audit/audit.service';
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
  async createPayment(orderId: string, buyerId: string, idempotencyKey: string, req?: Request) {
    return withOrderLock(orderId, async () => {
      const redisToken = await acquireLock(`payment:order:${orderId}`, 5000);
      try {
        const order = await prisma.order.findUnique({ where: { id: orderId } });
        if (!order) throw new Error('ORDER_NOT_FOUND');
        if (order.buyerId !== buyerId) throw new Error('UNAUTHORIZED_BUYER');
        if (order.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');

        const existingPaymentByKey = await prisma.payment.findUnique({ where: { idempotencyKey } });
        if (existingPaymentByKey) {
          if (existingPaymentByKey.orderId !== orderId || existingPaymentByKey.buyerId !== buyerId) {
            throw new Error('IDEMPOTENCY_MISMATCH');
          }
          return existingPaymentByKey;
        }

        const existingPaymentForOrder = await prisma.payment.findFirst({
          where: {
            orderId,
            status: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED, PaymentStatus.CAPTURED] },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (existingPaymentForOrder) {
          return existingPaymentForOrder;
        }

        const amountInPaise = Math.round(order.agreedPrice * order.agreedQuantity * 100);
        const intent = await provider.createPaymentIntent(amountInPaise, 'INR', idempotencyKey);

        try {
          const payment = await prisma.$transaction(async tx => {
            const currentOrder = await tx.order.findUnique({ where: { id: orderId } });
            if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
            if (currentOrder.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');

            const keyInTx = await tx.payment.findUnique({ where: { idempotencyKey } });
            if (keyInTx) {
              if (keyInTx.orderId !== orderId || keyInTx.buyerId !== buyerId) {
                throw new Error('IDEMPOTENCY_MISMATCH');
              }
              return keyInTx;
            }

            const activeInTx = await tx.payment.findFirst({
              where: {
                orderId,
                status: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED, PaymentStatus.CAPTURED] },
              },
              orderBy: { createdAt: 'desc' },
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
                status: intent.status as PaymentStatus,
                provider: 'MOCK_PROVIDER',
                providerTxId: intent.providerTxId,
                idempotencyKey,
              },
            });
          });

          await auditService.record({
            actorId: buyerId,
            actorRole: req?.user?.role || Role.BUYER,
            action: AuditAction.PAYMENT_CREATED,
            entityType: 'Payment',
            entityId: payment.id,
            metadata: { orderId, amount: payment.amount, status: payment.status },
            req,
          });

          return payment;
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
      } finally {
        if (redisToken) {
          await releaseLock(`payment:order:${orderId}`, redisToken);
        }
      }
    });
  }

  async simulatePaymentResult(paymentId: string, success: boolean, req?: Request) {
    const updated = await prisma.$transaction(async tx => {
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');
      if (payment.order.status === OrderStatus.CANCELLED) throw new Error('ORDER_CANCELLED');
      if (
        (
          [
            PaymentStatus.CAPTURED,
            PaymentStatus.REFUNDED,
            PaymentStatus.CANCELLED,
            PaymentStatus.FAILED,
          ] as PaymentStatus[]
        ).includes(payment.status)
      ) {
        throw new Error('PAYMENT_ALREADY_PROCESSED');
      }

      const newStatus = success ? PaymentStatus.CAPTURED : PaymentStatus.FAILED;
      const completedAt = success ? new Date() : null;
      const failureReason = success ? null : 'Simulated mock failure';

      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: newStatus,
          completedAt,
          failureReason,
        },
      });

      await tx.orderEvent.create({
        data: {
          orderId: payment.orderId,
          status: payment.order.status,
          description: `Payment ${success ? 'captured successfully' : 'failed'}`,
          location: 'System',
        },
      });

      return updatedPayment;
    });

    await auditService.record({
      actorId: req?.user?.id || updated.buyerId,
      actorRole: req?.user?.role || Role.BUYER,
      action: AuditAction.PAYMENT_SIMULATED,
      entityType: 'Payment',
      entityId: updated.id,
      metadata: { orderId: updated.orderId, success, status: updated.status },
      req,
    });

    return updated;
  }
}

export const paymentService = new PaymentService();
