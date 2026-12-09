import { Request } from 'express';
import { AuditAction, OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { acquireLockWithWait, releaseLock } from '../../infra/redis';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { invoiceService } from '../settlements/invoice.service';
import { calculateFeeBreakdown, calculateOrderGrossPaise } from './feeCalculator';
import { getPaymentProvider } from './providers/paymentProviderFactory';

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
      const redisToken = await acquireLockWithWait(`payment:order:${orderId}`, 8000, 3000);
      if (!redisToken) {
        throw new Error('CONCURRENT_PAYMENT_CONFLICT');
      }
      try {
        const order = await prisma.order.findUnique({
          where: { id: orderId },
          include: {
            supplier: { select: { location: true, farmerProfile: { select: { state: true } } } },
          },
        });
        if (!order) throw new Error('ORDER_NOT_FOUND');
        if (order.buyerId !== buyerId) throw new Error('UNAUTHORIZED_BUYER');
        if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.NO_SHOW) {
          throw new Error('ORDER_CANCELLED');
        }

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

        const amountInPaise = calculateOrderGrossPaise(order.agreedPrice, order.agreedQuantity);
        const supplierState =
          order.supplier.farmerProfile?.state || order.supplier.location || ENV.PLATFORM_STATE;
        const isInterState =
          Boolean(supplierState) &&
          !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
        const fees = calculateFeeBreakdown({
          grossAmountPaise: amountInPaise,
          isInterState,
        });

        const provider = getPaymentProvider();
        const intent = await provider.createOrderIntent({
          orderId,
          amountPaise: amountInPaise,
          currency: 'INR',
          idempotencyKey,
          receipt: `fc_ord_${orderId.replace(/-/g, '').slice(0, 24)}`,
          notes: { orderId, buyerId },
        });

        try {
          const payment = await prisma.$transaction(async tx => {
            const currentOrder = await tx.order.findUnique({ where: { id: orderId } });
            if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
            if (currentOrder.status === OrderStatus.CANCELLED || currentOrder.status === OrderStatus.NO_SHOW) {
              throw new Error('ORDER_CANCELLED');
            }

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
                grossAmountPaise: fees.grossAmountPaise,
                platformFeePaise: fees.platformFeePaise,
                gstOnFeePaise: fees.gstOnFeePaise,
                netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
                currency: 'INR',
                status: intent.status as PaymentStatus,
                provider: provider.providerName,
                providerOrderId: intent.providerOrderId,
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
            metadata: {
              orderId,
              amount: payment.amount,
              provider: payment.provider,
              status: payment.status,
            },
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

  async verifyCheckoutPayment(
    paymentId: string,
    actorId: string,
    input: { providerOrderId?: string; providerPaymentId: string; signature: string },
    req?: Request
  ) {
    const provider = getPaymentProvider();

    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: {
          order: {
            include: {
              supplier: { select: { location: true, farmerProfile: { select: { state: true } } } },
            },
          },
        },
      });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');
      if (payment.buyerId !== actorId && req?.user?.role !== Role.ADMIN) {
        throw new Error('FORBIDDEN');
      }
      if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.NO_SHOW) {
        throw new Error('ORDER_CANCELLED');
      }
      if (payment.status === PaymentStatus.CAPTURED) {
        return { payment, invoiceCreated: null as { id: string; invoiceNumber: string } | null };
      }
      if (payment.status === PaymentStatus.FAILED || payment.status === PaymentStatus.CANCELLED || payment.status === PaymentStatus.REFUNDED) {
        throw new Error('PAYMENT_ALREADY_PROCESSED');
      }

      const orderIdToCheck = input.providerOrderId || payment.providerOrderId || '';
      if (!orderIdToCheck || (payment.providerOrderId && orderIdToCheck !== payment.providerOrderId)) {
        throw new Error('PROVIDER_ORDER_MISMATCH');
      }

      const valid = provider.verifyCheckoutSignature({
        providerOrderId: orderIdToCheck,
        providerPaymentId: input.providerPaymentId,
        signature: input.signature,
      });
      if (!valid) {
        throw new Error('INVALID_PAYMENT_SIGNATURE');
      }

      const supplierState =
        payment.order.supplier.farmerProfile?.state || payment.order.supplier.location || ENV.PLATFORM_STATE;
      const isInterState =
        Boolean(supplierState) &&
        !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
      const fees = calculateFeeBreakdown({
        grossAmountPaise: payment.amount,
        isInterState,
      });

      const now = new Date();
      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: PaymentStatus.CAPTURED,
          providerPaymentId: input.providerPaymentId,
          providerTxId: input.providerPaymentId,
          providerSignature: 'VERIFIED',
          capturedAt: now,
          completedAt: now,
          grossAmountPaise: fees.grossAmountPaise,
          platformFeePaise: fees.platformFeePaise,
          gstOnFeePaise: fees.gstOnFeePaise,
          netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
          failureReason: null,
        },
      });

      await tx.orderEvent.create({
        data: {
          orderId: payment.orderId,
          status: payment.order.status,
          description: `Checkout payment verified (${payment.provider})`,
          location: 'Gateway',
        },
      });

      const inv = await invoiceService.issueBuyerReceiptInTx(tx, updatedPayment.id);
      return {
        payment: updatedPayment,
        invoiceCreated: inv.created ? { id: inv.invoice.id, invoiceNumber: inv.invoice.invoiceNumber } : null,
      };
    });

    if (result.invoiceCreated) {
      await invoiceService.recordInvoiceAudit(
        result.invoiceCreated.id,
        actorId,
        req?.user?.role || Role.BUYER,
        result.invoiceCreated.invoiceNumber
      );
    }

    await auditService.record({
      actorId,
      actorRole: req?.user?.role || Role.BUYER,
      action: AuditAction.PAYMENT_SIMULATED,
      entityType: 'Payment',
      entityId: result.payment.id,
      metadata: {
        orderId: result.payment.orderId,
        verifiedCheckout: true,
        provider: result.payment.provider,
        status: result.payment.status,
      },
      req,
    });

    return result.payment;
  }

  async simulatePaymentResult(paymentId: string, success: boolean, req?: Request) {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: {
          order: {
            include: {
              supplier: { select: { location: true, farmerProfile: { select: { state: true } } } },
            },
          },
        },
      });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');
      if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.NO_SHOW) {
        throw new Error('ORDER_CANCELLED');
      }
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
      const now = success ? new Date() : null;
      const failureReason = success ? null : 'Simulated mock failure';

      let feeUpdate: Record<string, number> = {};
      if (success) {
        const supplierState =
          payment.order.supplier.farmerProfile?.state || payment.order.supplier.location || ENV.PLATFORM_STATE;
        const isInterState =
          Boolean(supplierState) &&
          !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
        const fees = calculateFeeBreakdown({
          grossAmountPaise: payment.amount,
          isInterState,
        });
        feeUpdate = {
          grossAmountPaise: fees.grossAmountPaise,
          platformFeePaise: fees.platformFeePaise,
          gstOnFeePaise: fees.gstOnFeePaise,
          netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
        };
      }

      const updatedPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: newStatus,
          providerPaymentId: success ? `pay_sim_${payment.id.replace(/-/g, '').slice(0, 14)}` : undefined,
          capturedAt: now,
          completedAt: now,
          failureReason,
          ...feeUpdate,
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

      let invoiceCreated: { id: string; invoiceNumber: string } | null = null;
      if (success) {
        const inv = await invoiceService.issueBuyerReceiptInTx(tx, updatedPayment.id);
        if (inv.created) {
          invoiceCreated = { id: inv.invoice.id, invoiceNumber: inv.invoice.invoiceNumber };
        }
      }

      return { updatedPayment, invoiceCreated };
    });

    if (result.invoiceCreated) {
      await invoiceService.recordInvoiceAudit(
        result.invoiceCreated.id,
        req?.user?.id || result.updatedPayment.buyerId,
        req?.user?.role || Role.BUYER,
        result.invoiceCreated.invoiceNumber
      );
    }

    await auditService.record({
      actorId: req?.user?.id || result.updatedPayment.buyerId,
      actorRole: req?.user?.role || Role.BUYER,
      action: AuditAction.PAYMENT_SIMULATED,
      entityType: 'Payment',
      entityId: result.updatedPayment.id,
      metadata: { orderId: result.updatedPayment.orderId, success, status: result.updatedPayment.status },
      req,
    });

    if (success) {
      void analyticsService.trackEvent({
        eventName: 'payment_captured',
        userId: result.updatedPayment.buyerId,
        role: req?.user?.role || null,
        entityType: 'Payment',
        entityId: result.updatedPayment.id,
        properties: { amountPaise: result.updatedPayment.amount, mode: 'simulation' },
        requestId: req?.id ? String(req.id) : null,
      });
    }

    return result.updatedPayment;
  }
}

export const paymentService = new PaymentService();
