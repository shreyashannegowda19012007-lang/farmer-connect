import { Request } from 'express';
import {
  AuditAction,
  EscrowEntryType,
  FulfillmentMode,
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundReason,
  Role,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { calculateFeeBreakdown } from '../payments/feeCalculator';
import { invoiceService } from '../settlements/invoice.service';
import { payoutService } from '../settlements/payout.service';
import { refundService } from '../settlements/refund.service';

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
    if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.NO_SHOW) {
      throw new Error('ORDER_CANCELLED');
    }

    const lockRes = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const currentPayment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: {
          order: {
            include: {
              supplier: { select: { location: true, farmerProfile: { select: { state: true } } } },
            },
          },
        },
      });
      if (!currentPayment) throw new Error('PAYMENT_NOT_FOUND');
      if (currentPayment.order.status === OrderStatus.CANCELLED || currentPayment.order.status === OrderStatus.NO_SHOW) {
        throw new Error('ORDER_CANCELLED');
      }
      if (currentPayment.status !== PaymentStatus.CAPTURED) throw new Error('PAYMENT_NOT_CAPTURED');

      const existing = await tx.escrowLedger.findFirst({
        where: { paymentId, entryType: EscrowEntryType.ESCROW_LOCKED },
      });
      if (existing) throw new Error('PAYMENT_ALREADY_LOCKED');

      // Backfill fee breakdown on payment if created without breakdown
      if (!currentPayment.grossAmountPaise) {
        const supplierState =
          currentPayment.order.supplier.farmerProfile?.state ||
          currentPayment.order.supplier.location ||
          ENV.PLATFORM_STATE;
        const isInterState =
          Boolean(supplierState) &&
          !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
        const fees = calculateFeeBreakdown({
          grossAmountPaise: currentPayment.amount,
          isInterState,
        });
        await tx.payment.update({
          where: { id: currentPayment.id },
          data: {
            grossAmountPaise: fees.grossAmountPaise,
            platformFeePaise: fees.platformFeePaise,
            gstOnFeePaise: fees.gstOnFeePaise,
            netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
          },
        });
      }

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
          description:
            currentPayment.provider === 'razorpay'
              ? 'Escrow Locked (Razorpay Route On-Hold)'
              : 'Simulated Escrow Lock - No real funds',
        },
      });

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

      const inv = await invoiceService.issueBuyerReceiptInTx(tx, currentPayment.id);
      return { locked, invoice: inv.created ? inv.invoice : null };
    });

    await auditService.record({
      actorId: buyerId,
      actorRole: req?.user?.role || Role.BUYER,
      action: AuditAction.ESCROW_LOCKED,
      entityType: 'EscrowLedger',
      entityId: lockRes.locked.id,
      metadata: {
        orderId: lockRes.locked.orderId,
        paymentId: lockRes.locked.paymentId,
        amount: lockRes.locked.amount,
      },
      req,
    });

    if (lockRes.invoice) {
      await invoiceService.recordInvoiceAudit(
        lockRes.invoice.id,
        buyerId,
        req?.user?.role || Role.BUYER,
        lockRes.invoice.invoiceNumber
      );
    }

    return lockRes.locked;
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
    if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.NO_SHOW) {
      throw new Error('ORDER_CANCELLED');
    }
    if (payment.order.status !== OrderStatus.DELIVERED && payment.order.status !== OrderStatus.PICKED_UP) {
      throw new Error('ORDER_NOT_DELIVERED');
    }

    const releaseResult = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const currentPayment = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!currentPayment) throw new Error('PAYMENT_NOT_FOUND');

      const currentOrder = await tx.order.findUnique({ where: { id: payment.orderId } });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');
      if (currentOrder.status === OrderStatus.CANCELLED || currentOrder.status === OrderStatus.NO_SHOW) {
        throw new Error('ORDER_CANCELLED');
      }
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

      const effectiveReleasePaise = lockEntry.amount - currentPayment.refundedAmountPaise;
      if (effectiveReleasePaise <= 0) {
        throw new Error('ORDER_CANCELLED');
      }

      const ledgerEntry = await tx.escrowLedger.create({
        data: {
          orderId: payment.orderId,
          paymentId: payment.id,
          buyerId: payment.buyerId,
          supplierId: payment.order.supplierId,
          entryType: EscrowEntryType.ESCROW_RELEASED,
          amount: effectiveReleasePaise,
          currency: lockEntry.currency,
          direction: 'DEBIT',
          idempotencyKey,
          description:
            currentPayment.provider === 'razorpay'
              ? 'Escrow Released — Farmer Route payout scheduled'
              : 'Simulated Escrow Release - Farmer payout scheduled',
        },
      });

      const scheduled = await payoutService.schedulePayoutInTx(tx, {
        orderId: payment.orderId,
        paymentId: payment.id,
        effectiveGrossPaise: effectiveReleasePaise,
      });

      return { ledgerEntry, scheduled };
    });

    await auditService.record({
      actorId: requestorId,
      actorRole: Role.ADMIN,
      action: AuditAction.ESCROW_RELEASED,
      entityType: 'EscrowLedger',
      entityId: releaseResult.ledgerEntry.id,
      metadata: {
        orderId: releaseResult.ledgerEntry.orderId,
        paymentId: releaseResult.ledgerEntry.paymentId,
        amount: releaseResult.ledgerEntry.amount,
      },
      req,
    });

    if (releaseResult.scheduled.created) {
      const pOut = releaseResult.scheduled.payout;
      await auditService.record({
        actorId: requestorId,
        actorRole: Role.ADMIN,
        action: AuditAction.PAYOUT_SCHEDULED,
        entityType: 'FarmerPayout',
        entityId: pOut.id,
        metadata: {
          orderId: pOut.orderId,
          grossAmountPaise: pOut.grossAmountPaise,
          platformFeePaise: pOut.platformFeePaise,
          gstOnFeePaise: pOut.gstOnFeePaise,
          netPayoutPaise: pOut.netPayoutPaise,
        },
        req,
      });

      if (releaseResult.scheduled.commissionInvoiceId && releaseResult.scheduled.commissionInvoiceNumber) {
        await invoiceService.recordInvoiceAudit(
          releaseResult.scheduled.commissionInvoiceId,
          requestorId,
          Role.ADMIN,
          releaseResult.scheduled.commissionInvoiceNumber
        );
      }

      await payoutService.dispatchScheduledPayout(pOut.id).catch(() => {});
    }

    return releaseResult.ledgerEntry;
  }

  async cancelOrderEscrowInTx(
    tx: Prisma.TransactionClient,
    orderId: string,
    options?: {
      reason?: RefundReason;
      cancellationFeePaise?: number;
      actorId?: string | null;
      notes?: string;
    }
  ): Promise<number> {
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
            description:
              options?.reason === RefundReason.NO_SHOW
                ? 'Escrow Settled — Order marked NO_SHOW with policy deduction'
                : 'Escrow Refunded - Order cancelled',
          },
        });
        createdCancelCount += 1;
      }
    }

    await refundService.refundOrderPaymentsInTx(tx, {
      orderId,
      reason: options?.reason || RefundReason.BUYER_CANCEL,
      cancellationFeePaise: options?.cancellationFeePaise ?? 0,
      actorId: options?.actorId ?? null,
      notes: options?.notes,
    });

    return createdCancelCount;
  }
}

export const escrowService = new EscrowService();
