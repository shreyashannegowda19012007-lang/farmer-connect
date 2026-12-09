import { Request } from 'express';
import {
  AuditAction,
  EscrowEntryType,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  RefundReason,
  RefundStatus,
  Role,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { calculateFeeBreakdown } from '../payments/feeCalculator';
import { getPaymentProvider } from '../payments/providers/paymentProviderFactory';
import { invoiceService } from './invoice.service';

export interface OrderRefundResult {
  refundsCreated: number;
  refundIds: string[];
  totalRefundedNowPaise: number;
  creditNoteIds: string[];
}

export class RefundService {
  /**
   * Refunds all CAPTURED payments attached to a cancelled or NO_SHOW order
   * inside the caller's Prisma transaction, enforcing policy cancellation fees
   * and preventing double-refunds.
   */
  async refundOrderPaymentsInTx(
    tx: Prisma.TransactionClient,
    params: {
      orderId: string;
      reason: RefundReason;
      cancellationFeePaise?: number;
      actorId?: string | null;
      notes?: string;
    }
  ): Promise<OrderRefundResult> {
    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: {
        buyer: { select: { id: true, name: true } },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');

    const capturedPayments = await tx.payment.findMany({
      where: { orderId: params.orderId, status: PaymentStatus.CAPTURED },
      orderBy: { createdAt: 'asc' },
    });

    const provider = getPaymentProvider();
    const refundIds: string[] = [];
    const creditNoteIds: string[] = [];
    let totalRefundedNowPaise = 0;

    for (const pRow of capturedPayments) {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${pRow.id} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: pRow.id } });
      if (!payment || payment.status !== PaymentStatus.CAPTURED) continue;
      const remainingRefundable = payment.amount - payment.refundedAmountPaise;
      if (remainingRefundable <= 0) continue;

      const feePaise = Math.min(
        Math.max(0, Math.round(params.cancellationFeePaise ?? 0)),
        Math.max(0, remainingRefundable - 1)
      );
      const refundAmountPaise = remainingRefundable - feePaise;
      if (refundAmountPaise <= 0) continue;

      const idempotencyKey = `refund-order-${params.orderId}-${payment.id}-${params.reason}`;
      const existingRefund = await tx.refund.findUnique({ where: { idempotencyKey } });
      if (existingRefund) continue;

      const providerRef = await provider.initiateRefund({
        providerPaymentId: payment.providerPaymentId || payment.providerTxId || payment.id,
        amountPaise: refundAmountPaise,
        reverseAllTransfers: true,
        notes: { orderId: params.orderId, reason: params.reason },
        idempotencyKey,
      });

      const refund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          orderId: params.orderId,
          idempotencyKey,
          providerRefundId: providerRef.providerRefundId,
          amountPaise: refundAmountPaise,
          cancellationFeePaise: feePaise,
          reason: params.reason,
          status:
            providerRef.status === 'PROCESSED'
              ? RefundStatus.PROCESSED
              : RefundStatus.PROCESSING,
          initiatedById: params.actorId ?? null,
          notes: params.notes || null,
          processedAt: providerRef.status === 'PROCESSED' ? new Date() : null,
        },
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.REFUNDED,
          refundedAmountPaise: payment.refundedAmountPaise + refundAmountPaise,
        },
      });

      const creditNote = await invoiceService.issueCreditNoteInTx(tx, {
        paymentId: payment.id,
        orderId: params.orderId,
        recipientUserId: order.buyerId,
        recipientName: order.buyer.name,
        refundAmountPaise,
        cancellationFeePaise: feePaise,
        reason: params.reason,
      });
      if (creditNote.created) {
        creditNoteIds.push(creditNote.invoice.id);
      }

      refundIds.push(refund.id);
      totalRefundedNowPaise += refundAmountPaise;
    }

    return {
      refundsCreated: refundIds.length,
      refundIds,
      totalRefundedNowPaise,
      creditNoteIds,
    };
  }

  /**
   * ADMIN dispute / manual full or partial refund with strict over-refund guard.
   */
  async initiateAdminDisputeRefund(
    orderId: string,
    adminId: string,
    input: {
      amountPaise?: number;
      reason?: RefundReason;
      notes: string;
      idempotencyKey: string;
    },
    req?: Request
  ) {
    if (!input.idempotencyKey || input.idempotencyKey.trim() === '' || input.idempotencyKey.length > 100) {
      throw new Error('VALIDATION:Valid idempotencyKey (<=100 chars) is required');
    }
    if (!input.notes || input.notes.trim().length < 3) {
      throw new Error('VALIDATION:Refund reason notes (>=3 chars) are required');
    }

    const existingByKey = await prisma.refund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existingByKey) {
      if (existingByKey.orderId !== orderId) {
        throw new Error('IDEMPOTENCY_MISMATCH');
      }
      return existingByKey;
    }

    const reason = input.reason || RefundReason.DISPUTE_RESOLUTION;

    const refund = await prisma.$transaction(async tx => {
      // Lock the payment row with FOR UPDATE inside transaction to serialize concurrent refunds
      const lockedPayments = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Payment"
        WHERE "orderId" = ${orderId} AND "status" = 'CAPTURED'::"PaymentStatus"
        ORDER BY "createdAt" DESC
        LIMIT 1
        FOR UPDATE
      `;
      if (lockedPayments.length === 0) {
        const anyPayment = await tx.payment.findFirst({ where: { orderId }, orderBy: { createdAt: 'desc' } });
        if (!anyPayment) throw new Error('PAYMENT_NOT_FOUND');
        throw new Error('PAYMENT_NOT_REFUNDABLE');
      }

      const payment = await tx.payment.findUnique({
        where: { id: lockedPayments[0].id },
        include: {
          order: { include: { buyer: { select: { id: true, name: true } } } },
          escrowEntries: true,
          farmerPayouts: true,
        },
      });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');

      const releasedEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_RELEASED);
      if (releasedEscrow) {
        throw new Error('ESCROW_ALREADY_RELEASED');
      }

      const alreadyRefundedAgg = await tx.refund.aggregate({
        where: { paymentId: payment.id, status: { in: [RefundStatus.INITIATED, RefundStatus.PROCESSING, RefundStatus.PROCESSED] } },
        _sum: { amountPaise: true, cancellationFeePaise: true },
      });
      const totalUsedPaise =
        (alreadyRefundedAgg._sum.amountPaise ?? 0) + (alreadyRefundedAgg._sum.cancellationFeePaise ?? 0);
      const remainingPaise = payment.amount - totalUsedPaise;
      if (remainingPaise <= 0) {
        throw new Error('PAYMENT_ALREADY_FULLY_REFUNDED');
      }

      if (
        input.amountPaise !== undefined &&
        (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0)
      ) {
        throw new Error('VALIDATION:Refund amountPaise must be a positive integer');
      }

      const requestedAmount =
        input.amountPaise !== undefined ? input.amountPaise : remainingPaise;

      if (!Number.isInteger(requestedAmount) || requestedAmount <= 0) {
        throw new Error('VALIDATION:Refund amountPaise must be a positive integer');
      }
      if (requestedAmount > remainingPaise) {
        throw new Error('OVER_REFUND_EXCEEDS_REMAINING');
      }

      // Guard if payout is already PROCESSING or TRANSFERRED to farmer
      const inFlightOrDone = payment.farmerPayouts.find(
        p => p.status === PayoutStatus.TRANSFERRED || p.status === PayoutStatus.PROCESSING
      );
      if (inFlightOrDone) {
        throw new Error('PAYOUT_ALREADY_TRANSFERRED');
      }

      const provider = getPaymentProvider();
      const providerRef = await provider.initiateRefund({
        providerPaymentId: payment.providerPaymentId || payment.providerTxId || payment.id,
        amountPaise: requestedAmount,
        reverseAllTransfers: true,
        notes: { orderId, reason, notes: input.notes.trim() },
        idempotencyKey: input.idempotencyKey,
      });

      const createdRefund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          orderId,
          idempotencyKey: input.idempotencyKey,
          providerRefundId: providerRef.providerRefundId,
          amountPaise: requestedAmount,
          cancellationFeePaise: 0,
          reason,
          status:
            providerRef.status === 'PROCESSED'
              ? RefundStatus.PROCESSED
              : RefundStatus.PROCESSING,
          initiatedById: adminId,
          notes: input.notes.trim(),
          processedAt: providerRef.status === 'PROCESSED' ? new Date() : null,
        },
      });

      const newRefundedTotal = payment.refundedAmountPaise + requestedAmount;
      const isFullRefund = newRefundedTotal >= payment.amount;

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          refundedAmountPaise: newRefundedTotal,
          status: isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.CAPTURED,
        },
      });

      // On full dispute refund, settle locked unreleased escrow with ESCROW_CANCELLED
      const lockedEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_LOCKED);
      const cancelledEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_CANCELLED);
      if (isFullRefund && lockedEscrow && !cancelledEscrow) {
        await tx.escrowLedger.create({
          data: {
            orderId,
            paymentId: payment.id,
            buyerId: payment.buyerId,
            supplierId: payment.order.supplierId,
            entryType: EscrowEntryType.ESCROW_CANCELLED,
            amount: lockedEscrow.amount,
            currency: payment.currency,
            direction: 'DEBIT',
            idempotencyKey: `dispute-cancel-escrow-${orderId}-${payment.id}`,
            description: `Full Dispute Refund: ${input.notes.trim()}`,
          },
        });
      }

      await tx.orderEvent.create({
        data: {
          orderId,
          status: payment.order.status,
          description: `Dispute refund of ₹${(requestedAmount / 100).toFixed(2)} processed (${input.notes.trim()})`,
          location: 'Admin Finance',
        },
      });

      await invoiceService.issueCreditNoteInTx(tx, {
        paymentId: payment.id,
        orderId,
        recipientUserId: payment.buyerId,
        recipientName: payment.order.buyer.name,
        refundAmountPaise: requestedAmount,
        cancellationFeePaise: 0,
        reason: `${reason}: ${input.notes.trim()}`,
      });

      return createdRefund;
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.REFUND_PROCESSED,
      entityType: 'Refund',
      entityId: refund.id,
      metadata: {
        orderId,
        paymentId: refund.paymentId,
        amountPaise: refund.amountPaise,
        reason,
      },
      req,
    });

    return refund;
  }

  /**
   * Executes a dispute-resolution refund inside an existing DB transaction,
   * supporting BOTH pre-release held escrow AND post-release held/scheduled payouts
   * while keeping Payment, Escrow, FarmerPayout, and Reconciliation balanced.
   */
  async executeDisputeResolutionRefundInTx(
    tx: Prisma.TransactionClient,
    params: {
      orderId: string;
      adminId: string;
      disputeCode: string;
      amountPaise?: number;
      notes: string;
      idempotencyKey: string;
    }
  ) {
    const existingByKey = await tx.refund.findUnique({ where: { idempotencyKey: params.idempotencyKey } });
    if (existingByKey) {
      return existingByKey;
    }

    const lockedPayments = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Payment"
      WHERE "orderId" = ${params.orderId} AND "status" = 'CAPTURED'::"PaymentStatus"
      ORDER BY "createdAt" DESC
      LIMIT 1
      FOR UPDATE
    `;
    if (lockedPayments.length === 0) {
      const anyPayment = await tx.payment.findFirst({ where: { orderId: params.orderId }, orderBy: { createdAt: 'desc' } });
      if (!anyPayment) throw new Error('PAYMENT_NOT_FOUND');
      throw new Error('PAYMENT_NOT_REFUNDABLE');
    }

    const payment = await tx.payment.findUnique({
      where: { id: lockedPayments[0].id },
      include: {
        order: {
          include: {
            buyer: { select: { id: true, name: true } },
            supplier: {
              select: { id: true, location: true, farmerProfile: { select: { state: true } } },
            },
          },
        },
        escrowEntries: true,
        farmerPayouts: true,
      },
    });
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');

    const inFlightOrDone = payment.farmerPayouts.find(
      p => p.status === PayoutStatus.TRANSFERRED || p.status === PayoutStatus.PROCESSING
    );
    if (inFlightOrDone) {
      throw new Error('PAYOUT_ALREADY_TRANSFERRED');
    }

    const alreadyRefundedAgg = await tx.refund.aggregate({
      where: {
        paymentId: payment.id,
        status: { in: [RefundStatus.INITIATED, RefundStatus.PROCESSING, RefundStatus.PROCESSED] },
      },
      _sum: { amountPaise: true, cancellationFeePaise: true },
    });
    const totalUsedPaise =
      (alreadyRefundedAgg._sum.amountPaise ?? 0) + (alreadyRefundedAgg._sum.cancellationFeePaise ?? 0);
    const remainingPaise = payment.amount - totalUsedPaise;
    if (remainingPaise <= 0) {
      throw new Error('PAYMENT_ALREADY_FULLY_REFUNDED');
    }

    const requestedAmount = params.amountPaise !== undefined ? params.amountPaise : remainingPaise;
    if (!Number.isInteger(requestedAmount) || requestedAmount <= 0) {
      throw new Error('VALIDATION:Refund amountPaise must be a positive integer');
    }
    if (requestedAmount > remainingPaise) {
      throw new Error('OVER_REFUND_EXCEEDS_REMAINING');
    }

    const provider = getPaymentProvider();
    const providerRef = await provider.initiateRefund({
      providerPaymentId: payment.providerPaymentId || payment.providerTxId || payment.id,
      amountPaise: requestedAmount,
      reverseAllTransfers: true,
      notes: { orderId: params.orderId, disputeCode: params.disputeCode, notes: params.notes.trim() },
      idempotencyKey: params.idempotencyKey,
    });

    const createdRefund = await tx.refund.create({
      data: {
        paymentId: payment.id,
        orderId: params.orderId,
        idempotencyKey: params.idempotencyKey,
        providerRefundId: providerRef.providerRefundId,
        amountPaise: requestedAmount,
        cancellationFeePaise: 0,
        reason: RefundReason.DISPUTE_RESOLUTION,
        status:
          providerRef.status === 'PROCESSED' ? RefundStatus.PROCESSED : RefundStatus.PROCESSING,
        initiatedById: params.adminId,
        notes: `${params.disputeCode}: ${params.notes.trim()}`,
        processedAt: providerRef.status === 'PROCESSED' ? new Date() : null,
      },
    });

    const newRefundedTotal = payment.refundedAmountPaise + requestedAmount;
    const isFullRefund = newRefundedTotal >= payment.amount;

    const lockedEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_LOCKED);
    const releasedEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_RELEASED);
    const cancelledEscrow = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_CANCELLED);
    const activePayout = payment.farmerPayouts.find(p => p.status !== PayoutStatus.REVERSED);

    if (releasedEscrow && activePayout) {
      const remainingPayoutGross = Math.max(0, payment.amount - newRefundedTotal);
      if (isFullRefund || remainingPayoutGross === 0) {
        await tx.farmerPayout.update({
          where: { id: activePayout.id },
          data: {
            status: PayoutStatus.REVERSED,
            failureReason: `Reversed by dispute ${params.disputeCode} full refund`,
          },
        });
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            refundedAmountPaise: newRefundedTotal,
            status: PaymentStatus.REFUNDED,
            grossAmountPaise: 0,
            platformFeePaise: 0,
            gstOnFeePaise: 0,
            netFarmerPayoutPaise: 0,
          },
        });
      } else {
        const supplierState =
          payment.order.supplier.farmerProfile?.state ||
          payment.order.supplier.location ||
          ENV.PLATFORM_STATE;
        const isInterState =
          Boolean(supplierState) &&
          !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
        const fees = calculateFeeBreakdown({
          grossAmountPaise: remainingPayoutGross,
          isInterState,
        });

        await tx.farmerPayout.update({
          where: { id: activePayout.id },
          data: {
            grossAmountPaise: fees.grossAmountPaise,
            platformFeePaise: fees.platformFeePaise,
            gstOnFeePaise: fees.gstOnFeePaise,
            netPayoutPaise: fees.netFarmerPayoutPaise,
            status: PayoutStatus.SCHEDULED,
            failureReason: null,
          },
        });
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            refundedAmountPaise: newRefundedTotal,
            status: PaymentStatus.CAPTURED,
            grossAmountPaise: fees.grossAmountPaise,
            platformFeePaise: fees.platformFeePaise,
            gstOnFeePaise: fees.gstOnFeePaise,
            netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
          },
        });
      }
    } else {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          refundedAmountPaise: newRefundedTotal,
          status: isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.CAPTURED,
        },
      });
      if (isFullRefund && lockedEscrow && !cancelledEscrow && !releasedEscrow) {
        await tx.escrowLedger.create({
          data: {
            orderId: params.orderId,
            paymentId: payment.id,
            buyerId: payment.buyerId,
            supplierId: payment.order.supplierId,
            entryType: EscrowEntryType.ESCROW_CANCELLED,
            amount: lockedEscrow.amount,
            currency: payment.currency,
            direction: 'DEBIT',
            idempotencyKey: `dispute-cancel-escrow-${params.orderId}-${payment.id}`,
            description: `${params.disputeCode}: Full Dispute Refund`,
          },
        });
      }
    }

    await tx.orderEvent.create({
      data: {
        orderId: params.orderId,
        status: payment.order.status,
        description: `Dispute ${params.disputeCode} refund of Rs ${(requestedAmount / 100).toFixed(2)} processed`,
        location: 'Admin Dispute Desk',
      },
    });

    await invoiceService.issueCreditNoteInTx(tx, {
      paymentId: payment.id,
      orderId: params.orderId,
      recipientUserId: payment.buyerId,
      recipientName: payment.order.buyer.name,
      refundAmountPaise: requestedAmount,
      cancellationFeePaise: 0,
      reason: `${params.disputeCode}: ${params.notes.trim()}`,
    });

    return createdRefund;
  }

  async listRefundsForOrderOrUser(userId: string, role: Role, orderId?: string) {
    const where: Prisma.RefundWhereInput = {
      ...(orderId ? { orderId } : {}),
      ...(role === Role.ADMIN
        ? {}
        : {
            OR: [{ order: { buyerId: userId } }, { order: { supplierId: userId } }],
          }),
    };
    return await prisma.refund.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
  }
}

export const refundService = new RefundService();
