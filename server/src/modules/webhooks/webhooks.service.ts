import crypto from 'crypto';
import { Request } from 'express';
import {
  AuditAction,
  EscrowEntryType,
  FulfillmentMode,
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  RefundStatus,
  WebhookStatus,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { handoverService } from '../handover/handover.service';
import { calculateFeeBreakdown } from '../payments/feeCalculator';
import { getPaymentProvider } from '../payments/providers/paymentProviderFactory';
import { invoiceService } from '../settlements/invoice.service';

export class WebhooksService {
  async processRazorpayWebhook(params: {
    rawBody: Buffer;
    signatureHeader: string;
    eventIdHeader?: string;
    req?: Request;
  }) {
    const provider = getPaymentProvider();
    const { rawBody, signatureHeader, eventIdHeader, req } = params;

    if (!rawBody || !Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      throw new Error('EMPTY_BODY');
    }

    const signatureValid = provider.verifyWebhookSignature(rawBody, signatureHeader);
    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

    if (!signatureValid) {
      await auditService.record({
        actorId: null,
        actorRole: null,
        action: AuditAction.WEBHOOK_SIGNATURE_INVALID,
        entityType: 'WebhookEvent',
        entityId: eventIdHeader || payloadHash.slice(0, 16),
        metadata: {
          provider: provider.providerName,
          signaturePresent: Boolean(signatureHeader),
          payloadHash,
        },
        req,
      });
      throw new Error('INVALID_WEBHOOK_SIGNATURE');
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new Error('INVALID_JSON');
    }

    const eventType = typeof parsed?.event === 'string' ? parsed.event : '';
    if (!eventType) {
      throw new Error('MISSING_EVENT_TYPE');
    }

    const providerEventId =
      (eventIdHeader && eventIdHeader.trim()) ||
      (typeof parsed?.id === 'string' && parsed.id.trim()) ||
      `${eventType}:${payloadHash}`;

    let webhookRecordId: string;
    try {
      const created = await prisma.webhookEvent.create({
        data: {
          provider: provider.providerName,
          providerEventId,
          eventType,
          payloadHash,
          payload: parsed as Prisma.InputJsonValue,
          status: WebhookStatus.RECEIVED,
        },
      });
      webhookRecordId = created.id;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        // Strict replay protection: duplicate providerEventId returns 200 without re-executing
        return {
          received: true,
          duplicate: true,
          providerEventId,
          eventType,
        };
      }
      throw err;
    }

    try {
      const outcome = await prisma.$transaction(async tx => {
        if (eventType === 'payment.captured') {
          return await this.handlePaymentCapturedInTx(tx, parsed);
        }
        if (eventType === 'payment.failed') {
          return await this.handlePaymentFailedInTx(tx, parsed);
        }
        if (eventType === 'refund.processed' || eventType === 'refund.failed') {
          return await this.handleRefundEventInTx(tx, eventType, parsed);
        }
        if (eventType === 'transfer.processed' || eventType === 'transfer.failed') {
          return await this.handleTransferEventInTx(tx, eventType, parsed);
        }
        return { handled: false, reason: 'UNSUBSCRIBED_EVENT' };
      });

      await prisma.webhookEvent.update({
        where: { id: webhookRecordId },
        data: {
          status: outcome.handled ? WebhookStatus.PROCESSED : WebhookStatus.IGNORED,
          processedAt: new Date(),
        },
      });

      await auditService.record({
        actorId: null,
        actorRole: null,
        action: AuditAction.WEBHOOK_RECEIVED,
        entityType: 'WebhookEvent',
        entityId: webhookRecordId,
        metadata: {
          provider: provider.providerName,
          providerEventId,
          eventType,
          handled: outcome.handled,
        },
        req,
      });

      if (eventType === 'payment.captured' && outcome.handled) {
        const paymentId = (outcome as { paymentId?: string }).paymentId;
        void analyticsService.trackEvent({
          eventName: 'payment_captured',
          entityType: 'Payment',
          entityId: paymentId || null,
          properties: { providerEventId, mode: 'webhook' },
          requestId: req?.id ? String(req.id) : null,
        });
      }

      return {
        received: true,
        duplicate: false,
        providerEventId,
        eventType,
        ...outcome,
      };
    } catch (err: any) {
      await prisma.webhookEvent.update({
        where: { id: webhookRecordId },
        data: {
          status: WebhookStatus.FAILED,
          errorMessage: err?.message || 'Webhook processing error',
          processedAt: new Date(),
        },
      });
      throw err;
    }
  }

  private async handlePaymentCapturedInTx(tx: Prisma.TransactionClient, parsed: any) {
    const entity = parsed?.payload?.payment?.entity;
    const providerPaymentId: string | undefined = entity?.id;
    const providerOrderId: string | undefined = entity?.order_id;
    const orderIdNote: string | undefined = entity?.notes?.orderId;

    const candidate = await tx.payment.findFirst({
      where: {
        OR: [
          ...(providerPaymentId ? [{ providerPaymentId }] : []),
          ...(providerOrderId ? [{ providerOrderId }] : []),
          ...(orderIdNote ? [{ orderId: orderIdNote, status: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED] } }] : []),
        ],
      },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    });

    if (!candidate) return { handled: false, reason: 'PAYMENT_NOT_FOUND' };

    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${candidate.id} FOR UPDATE`;
    const payment = await tx.payment.findUnique({
      where: { id: candidate.id },
      include: {
        order: {
          include: {
            supplier: { select: { location: true, farmerProfile: { select: { state: true } } } },
          },
        },
      },
    });

    if (!payment) return { handled: false, reason: 'PAYMENT_NOT_FOUND' };
    if (
      payment.order.status === OrderStatus.CANCELLED ||
      payment.order.status === OrderStatus.NO_SHOW ||
      payment.status === PaymentStatus.REFUNDED ||
      payment.status === PaymentStatus.CANCELLED
    ) {
      return { handled: false, reason: 'ORDER_OR_PAYMENT_TERMINAL' };
    }

    // Verify captured webhook amount matches payment.amount if provided
    if (typeof entity?.amount === 'number' && entity.amount !== payment.amount) {
      throw new Error(`AMOUNT_MISMATCH:${entity.amount}:${payment.amount}`);
    }

    const supplierState =
      payment.order.supplier.farmerProfile?.state ||
      payment.order.supplier.location ||
      ENV.PLATFORM_STATE;
    const isInterState =
      Boolean(supplierState) &&
      !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());
    const fees = calculateFeeBreakdown({
      grossAmountPaise: payment.amount,
      isInterState,
    });

    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.CAPTURED,
        providerPaymentId: providerPaymentId || payment.providerPaymentId,
        providerTxId: providerPaymentId || payment.providerTxId,
        capturedAt: payment.capturedAt || new Date(),
        completedAt: payment.completedAt || new Date(),
        grossAmountPaise: fees.grossAmountPaise,
        platformFeePaise: fees.platformFeePaise,
        gstOnFeePaise: fees.gstOnFeePaise,
        netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
        failureReason: null,
      },
    });

    // Idempotently auto-lock escrow if not already locked
    const existingLock = await tx.escrowLedger.findFirst({
      where: { paymentId: updated.id, entryType: EscrowEntryType.ESCROW_LOCKED },
    });
    if (!existingLock) {
      await tx.escrowLedger.create({
        data: {
          orderId: updated.orderId,
          paymentId: updated.id,
          buyerId: updated.buyerId,
          supplierId: payment.order.supplierId,
          entryType: EscrowEntryType.ESCROW_LOCKED,
          amount: updated.amount,
          currency: updated.currency,
          direction: 'CREDIT',
          idempotencyKey: `wh-lock-${updated.id}`,
          description: `Escrow Locked via ${updated.provider} webhook`,
        },
      });
    }

    // Confirm RESERVED route-pickup order and ensure handover OTP/QR exists
    if (
      payment.order.fulfillmentMode === FulfillmentMode.ROUTE_PICKUP &&
      payment.order.status === OrderStatus.RESERVED
    ) {
      await tx.order.update({
        where: { id: updated.orderId },
        data: { status: OrderStatus.CONFIRMED },
      });
      await tx.orderEvent.create({
        data: {
          orderId: updated.orderId,
          status: OrderStatus.CONFIRMED,
          description: 'Payment captured via webhook & escrow locked — pickup booking confirmed',
          location: 'System',
        },
      });
      await handoverService.ensureHandoverRecordInTx(tx, updated.orderId);
    }

    await invoiceService.issueBuyerReceiptInTx(tx, updated.id);
    return { handled: true, paymentId: updated.id };
  }

  private async handlePaymentFailedInTx(tx: Prisma.TransactionClient, parsed: any) {
    const entity = parsed?.payload?.payment?.entity;
    const providerPaymentId: string | undefined = entity?.id;
    const providerOrderId: string | undefined = entity?.order_id;
    const reason: string = entity?.error_description || 'Gateway payment failure';

    const candidate = await tx.payment.findFirst({
      where: {
        OR: [
          ...(providerPaymentId ? [{ providerPaymentId }] : []),
          ...(providerOrderId ? [{ providerOrderId }] : []),
        ],
      },
      select: { id: true },
    });
    if (!candidate) return { handled: false, reason: 'PAYMENT_NOT_FOUND' };

    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${candidate.id} FOR UPDATE`;
    const payment = await tx.payment.findUnique({
      where: { id: candidate.id },
      include: { order: { select: { status: true } } },
    });
    if (!payment) return { handled: false, reason: 'PAYMENT_NOT_FOUND' };
    if (payment.status !== PaymentStatus.PENDING && payment.status !== PaymentStatus.AUTHORIZED) {
      return { handled: false, reason: 'ALREADY_FINALIZED' };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.FAILED,
        providerPaymentId: providerPaymentId || payment.providerPaymentId,
        failureReason: reason,
      },
    });

    await tx.orderEvent.create({
      data: {
        orderId: payment.orderId,
        status: payment.order.status,
        description: `Payment failed (${reason})`,
        location: 'Gateway',
      },
    });

    return { handled: true, paymentId: payment.id };
  }

  private async handleRefundEventInTx(
    tx: Prisma.TransactionClient,
    eventType: 'refund.processed' | 'refund.failed',
    parsed: any
  ) {
    const entity = parsed?.payload?.refund?.entity;
    const providerRefundId: string | undefined = entity?.id;
    if (!providerRefundId) return { handled: false, reason: 'MISSING_REFUND_ID' };

    const refundMeta = await tx.refund.findUnique({
      where: { providerRefundId },
      select: { id: true, paymentId: true },
    });
    if (!refundMeta) return { handled: false, reason: 'REFUND_NOT_FOUND' };

    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${refundMeta.paymentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundMeta.id} FOR UPDATE`;
    const refund = await tx.refund.findUnique({ where: { id: refundMeta.id } });
    if (!refund) return { handled: false, reason: 'REFUND_NOT_FOUND' };

    if (eventType === 'refund.processed') {
      await tx.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.PROCESSED, processedAt: refund.processedAt || new Date(), failureReason: null },
      });
    } else {
      const wasActive =
        refund.status === RefundStatus.INITIATED || refund.status === RefundStatus.PROCESSING;
      await tx.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.FAILED, failureReason: entity?.error_description || 'Gateway refund failure' },
      });
      if (wasActive) {
        const pmt = await tx.payment.findUnique({ where: { id: refund.paymentId } });
        if (pmt) {
          const adjustedRefunded = Math.max(0, pmt.refundedAmountPaise - refund.amountPaise);
          await tx.payment.update({
            where: { id: pmt.id },
            data: {
              refundedAmountPaise: adjustedRefunded,
              status: adjustedRefunded < pmt.amount && pmt.status === PaymentStatus.REFUNDED
                ? PaymentStatus.CAPTURED
                : pmt.status,
            },
          });
        }
      }
    }

    return { handled: true, refundId: refund.id };
  }

  private async handleTransferEventInTx(
    tx: Prisma.TransactionClient,
    eventType: 'transfer.processed' | 'transfer.failed',
    parsed: any
  ) {
    const entity = parsed?.payload?.transfer?.entity;
    const providerTransferId: string | undefined = entity?.id;
    if (!providerTransferId) return { handled: false, reason: 'MISSING_TRANSFER_ID' };

    const payout = await tx.farmerPayout.findUnique({ where: { providerTransferId } });
    if (!payout) return { handled: false, reason: 'PAYOUT_NOT_FOUND' };

    if (eventType === 'transfer.processed') {
      await tx.farmerPayout.update({
        where: { id: payout.id },
        data: { status: PayoutStatus.TRANSFERRED, transferredAt: payout.transferredAt || new Date(), failureReason: null },
      });
    } else {
      await tx.farmerPayout.update({
        where: { id: payout.id },
        data: { status: PayoutStatus.FAILED, failureReason: entity?.error?.description || 'Route transfer failed', retryCount: { increment: 1 } },
      });
    }

    return { handled: true, payoutId: payout.id };
  }
}

export const webhooksService = new WebhooksService();
