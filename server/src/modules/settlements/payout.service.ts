import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  PayoutStatus,
  Prisma,
  Role,
  SettlementBatchStatus,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { calculateFeeBreakdown } from '../payments/feeCalculator';
import { getPaymentProvider } from '../payments/providers/paymentProviderFactory';
import { enqueueNotification, enqueuePayoutTransfer } from '../../infra/queues';
import { invoiceService } from './invoice.service';

function csvSafeCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  // Neutralize CSV formula injection (Excel / Google Sheets DDE protection)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class PayoutService {
  /**
   * Schedules a FarmerPayout inside an existing Prisma transaction upon Escrow release
   * (DELIVERED or PICKED_UP) and issues the GST Commission Tax Invoice.
   */
  async schedulePayoutInTx(
    tx: Prisma.TransactionClient,
    params: {
      orderId: string;
      paymentId: string;
      effectiveGrossPaise: number;
    }
  ) {
    const existing = await tx.farmerPayout.findUnique({ where: { orderId: params.orderId } });
    if (existing) {
      return { created: false, payout: existing, commissionInvoiceId: null as string | null };
    }

    const order = await tx.order.findUnique({
      where: { id: params.orderId },
      include: {
        produce: { select: { managedByFpoId: true } },
        supplier: {
          select: {
            id: true,
            location: true,
            farmerProfile: { select: { state: true, fpoId: true } },
          },
        },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');

    const supplierState =
      order.supplier.farmerProfile?.state || order.supplier.location || ENV.PLATFORM_STATE;
    const isInterState =
      Boolean(supplierState) &&
      !supplierState.toLowerCase().includes(ENV.PLATFORM_STATE.toLowerCase());

    const fees = calculateFeeBreakdown({
      grossAmountPaise: params.effectiveGrossPaise,
      isInterState,
    });

    const fpoId =
      order.produce?.managedByFpoId || order.supplier.farmerProfile?.fpoId || null;

    await tx.payment.update({
      where: { id: params.paymentId },
      data: {
        grossAmountPaise: fees.grossAmountPaise,
        platformFeePaise: fees.platformFeePaise,
        gstOnFeePaise: fees.gstOnFeePaise,
        netFarmerPayoutPaise: fees.netFarmerPayoutPaise,
      },
    });

    const openDispute = await tx.dispute.findFirst({
      where: {
        orderId: params.orderId,
        status: { in: ['OPEN', 'UNDER_REVIEW', 'AWAITING_EVIDENCE'] },
      },
      select: { disputeCode: true },
    });

    const payout = await tx.farmerPayout.create({
      data: {
        orderId: params.orderId,
        paymentId: params.paymentId,
        farmerId: order.supplierId,
        fpoId,
        idempotencyKey: `payout-order-${params.orderId}`,
        grossAmountPaise: fees.grossAmountPaise,
        platformFeePaise: fees.platformFeePaise,
        gstOnFeePaise: fees.gstOnFeePaise,
        netPayoutPaise: fees.netFarmerPayoutPaise,
        status: openDispute ? PayoutStatus.ON_HOLD : PayoutStatus.SCHEDULED,
        failureReason: openDispute
          ? `Held automatically by open dispute ${openDispute.disputeCode}`
          : null,
        scheduledFor: new Date(),
      },
    });

    const commInv = await invoiceService.issueCommissionTaxInvoiceInTx(
      tx,
      params.paymentId,
      fees.grossAmountPaise
    );

    return {
      created: true,
      payout,
      commissionInvoiceId: commInv.created ? commInv.invoice.id : null,
      commissionInvoiceNumber: commInv.invoice.invoiceNumber,
    };
  }

  /**
   * Executes a scheduled/failed payout transfer via configured PaymentProvider
   * (Razorpay Route linked account transfer or deterministic mock transfer).
   */
  async executePayoutTransfer(
    payoutId: string,
    actorId?: string,
    actorRole?: Role,
    req?: Request,
    options?: { allowUnhold?: boolean }
  ) {
    const payout = await prisma.farmerPayout.findUnique({
      where: { id: payoutId },
      include: {
        payment: true,
        order: true,
        farmer: {
          select: {
            id: true,
            name: true,
            farmerProfile: { select: { razorpayLinkedAccountId: true, payoutsEnabled: true } },
          },
        },
      },
    });
    if (!payout) throw new Error('PAYOUT_NOT_FOUND');

    if (payout.status === PayoutStatus.TRANSFERRED) {
      return payout;
    }
    if (payout.status === PayoutStatus.REVERSED) {
      throw new Error('PAYOUT_REVERSED');
    }
    if (
      payout.order.status !== OrderStatus.DELIVERED &&
      payout.order.status !== OrderStatus.PICKED_UP
    ) {
      throw new Error('ORDER_NOT_COMPLETED');
    }

    const activeDisputesCount = await prisma.dispute.count({
      where: {
        orderId: payout.orderId,
        status: { in: ['OPEN', 'UNDER_REVIEW', 'AWAITING_EVIDENCE'] },
      },
    });
    if (activeDisputesCount > 0) {
      throw new Error('PAYOUT_HELD_BY_DISPUTE');
    }

    if (payout.status === PayoutStatus.ON_HOLD && !options?.allowUnhold) {
      throw new Error('PAYOUT_ON_HOLD');
    }

    const provider = getPaymentProvider();
    const linkedAccount = payout.farmer.farmerProfile?.razorpayLinkedAccountId;

    if (
      provider.providerName === 'razorpay' &&
      (!linkedAccount || !payout.farmer.farmerProfile?.payoutsEnabled)
    ) {
      const held = await prisma.farmerPayout.update({
        where: { id: payout.id },
        data: {
          status: PayoutStatus.ON_HOLD,
          failureReason: 'Farmer Razorpay linked account is not enabled yet',
        },
      });
      return held;
    }

    const allowedStatuses = options?.allowUnhold
      ? [PayoutStatus.SCHEDULED, PayoutStatus.FAILED, PayoutStatus.ON_HOLD]
      : [PayoutStatus.SCHEDULED, PayoutStatus.FAILED];

    const claimed = await prisma.farmerPayout.updateMany({
      where: {
        id: payout.id,
        status: { in: allowedStatuses },
      },
      data: {
        status: PayoutStatus.PROCESSING,
        failureReason: null,
      },
    });
    if (claimed.count === 0) {
      const latest = await prisma.farmerPayout.findUnique({ where: { id: payout.id } });
      return latest!;
    }

    try {
      const transfer = await provider.createRouteTransfer({
        providerPaymentId:
          payout.payment.providerPaymentId || payout.payment.providerTxId || payout.payment.id,
        linkedAccountId: linkedAccount || `acc_mock_${payout.farmerId.slice(0, 10)}`,
        amountPaise: payout.netPayoutPaise,
        currency: 'INR',
        onHold: false,
        notes: {
          orderId: payout.orderId,
          farmerId: payout.farmerId,
          fulfillmentMode:
            payout.order.fulfillmentMode || FulfillmentMode.B2B_DELIVERY,
        },
        idempotencyKey: payout.idempotencyKey,
      });

      const updatedCount = await prisma.farmerPayout.updateMany({
        where: { id: payout.id, status: PayoutStatus.PROCESSING },
        data: {
          providerTransferId: transfer.providerTransferId,
          status:
            transfer.status === 'TRANSFERRED'
              ? PayoutStatus.TRANSFERRED
              : PayoutStatus.PROCESSING,
          transferredAt: transfer.status === 'TRANSFERRED' ? new Date() : null,
          failureReason: null,
        },
      });
      const transferred = await prisma.farmerPayout.findUniqueOrThrow({ where: { id: payout.id } });
      if (updatedCount.count === 0) {
        return transferred;
      }

      await auditService.record({
        actorId,
        actorRole: actorRole || Role.ADMIN,
        action: AuditAction.PAYOUT_TRANSFERRED,
        entityType: 'FarmerPayout',
        entityId: transferred.id,
        metadata: {
          orderId: transferred.orderId,
          netPayoutPaise: transferred.netPayoutPaise,
          providerTransferId: transferred.providerTransferId,
        },
        req,
      });

      if (transferred.status === PayoutStatus.TRANSFERRED) {
        await enqueueNotification({
          type: 'PAYOUT_TRANSFERRED',
          orderId: transferred.orderId,
          recipientId: transferred.farmerId,
          message: `Net settlement of Rs ${(transferred.netPayoutPaise / 100).toFixed(2)} has been transferred.`,
          payload: { payoutId: transferred.id, netPayoutPaise: transferred.netPayoutPaise },
        });
      }

      return transferred;
    } catch (err: any) {
      const failed = await prisma.farmerPayout.update({
        where: { id: payout.id },
        data: {
          status: PayoutStatus.FAILED,
          failureReason: err?.message || 'Transfer execution error',
          retryCount: { increment: 1 },
        },
      });

      await auditService.record({
        actorId,
        actorRole: actorRole || Role.ADMIN,
        action: AuditAction.PAYOUT_FAILED,
        entityType: 'FarmerPayout',
        entityId: failed.id,
        metadata: { orderId: failed.orderId, reason: failed.failureReason },
        req,
      });

      throw err;
    }
  }

  async dispatchScheduledPayout(payoutId: string) {
    // Runs immediately in test/mock/no-worker modes; in live worker mode enqueue to BullMQ once
    if (ENV.NODE_ENV === 'test' || ENV.DISABLE_WORKERS || ENV.PAYMENT_PROVIDER === 'mock') {
      return await this.executePayoutTransfer(payoutId);
    }
    await enqueuePayoutTransfer(payoutId);
    return await prisma.farmerPayout.findUnique({ where: { id: payoutId } });
  }

  async listMyPayouts(userId: string, role: Role) {
    const where: Prisma.FarmerPayoutWhereInput =
      role === Role.ADMIN
        ? {}
        : {
            OR: [{ farmerId: userId }, { fpoId: userId }],
          };

    return await prisma.farmerPayout.findMany({
      where,
      include: {
        order: {
          select: {
            id: true,
            status: true,
            fulfillmentMode: true,
            produce: { select: { crop: true, unit: true } },
            buyer: { select: { name: true } },
          },
        },
        settlementBatch: { select: { id: true, batchCode: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listAdminPayouts(status?: PayoutStatus) {
    return await prisma.farmerPayout.findMany({
      where: status ? { status } : {},
      include: {
        farmer: { select: { id: true, name: true, email: true, phone: true } },
        fpo: { select: { id: true, name: true } },
        order: {
          select: {
            id: true,
            status: true,
            fulfillmentMode: true,
            produce: { select: { crop: true } },
          },
        },
        settlementBatch: { select: { id: true, batchCode: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async generateSettlementBatch(
    adminId: string,
    input?: { periodStart?: Date; periodEnd?: Date },
    req?: Request
  ) {
    const periodEnd = input?.periodEnd || new Date();
    const periodStart = input?.periodStart || new Date(0);

    // Execute any remaining SCHEDULED payouts first so ready transfers get provider IDs cleanly
    const scheduled = await prisma.farmerPayout.findMany({
      where: {
        settlementBatchId: null,
        status: PayoutStatus.SCHEDULED,
        scheduledFor: { gte: periodStart, lte: periodEnd },
      },
      select: { id: true },
    });
    for (const row of scheduled) {
      await this.executePayoutTransfer(row.id, adminId, Role.ADMIN, req).catch(() => {});
    }

    const batch = await prisma.$transaction(async tx => {
      const eligible = await tx.farmerPayout.findMany({
        where: {
          settlementBatchId: null,
          status: { in: [PayoutStatus.SCHEDULED, PayoutStatus.PROCESSING, PayoutStatus.TRANSFERRED] },
          scheduledFor: { gte: periodStart, lte: periodEnd },
        },
        orderBy: { createdAt: 'asc' },
      });

      if (eligible.length === 0) {
        throw new Error('NO_ELIGIBLE_PAYOUTS');
      }

      const seqRows = await tx.$queryRaw<Array<{ seq: bigint | number }>>`
        SELECT nextval('settlement_batch_seq') AS seq
      `;
      const seq = Number(seqRows[0]?.seq ?? 1);
      const yyyymm = `${periodEnd.getUTCFullYear()}${String(periodEnd.getUTCMonth() + 1).padStart(2, '0')}`;
      const batchCode = `SB-${yyyymm}-${String(seq).padStart(4, '0')}`;

      const totalGrossPaise = eligible.reduce((s, p) => s + p.grossAmountPaise, 0);
      const totalCommissionPaise = eligible.reduce((s, p) => s + p.platformFeePaise, 0);
      const totalGstPaise = eligible.reduce((s, p) => s + p.gstOnFeePaise, 0);
      const totalNetPayoutPaise = eligible.reduce((s, p) => s + p.netPayoutPaise, 0);
      const allTransferred = eligible.every(p => p.status === PayoutStatus.TRANSFERRED);

      const created = await tx.settlementBatch.create({
        data: {
          batchCode,
          periodStart,
          periodEnd,
          totalPayoutsCount: eligible.length,
          totalGrossPaise,
          totalCommissionPaise,
          totalGstPaise,
          totalNetPayoutPaise,
          status: allTransferred ? SettlementBatchStatus.COMPLETED : SettlementBatchStatus.OPEN,
          generatedById: adminId,
          completedAt: allTransferred ? new Date() : null,
        },
      });

      await tx.farmerPayout.updateMany({
        where: { id: { in: eligible.map(p => p.id) } },
        data: { settlementBatchId: created.id },
      });

      return created;
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.SETTLEMENT_GENERATED,
      entityType: 'SettlementBatch',
      entityId: batch.id,
      metadata: {
        batchCode: batch.batchCode,
        totalPayoutsCount: batch.totalPayoutsCount,
        totalNetPayoutPaise: batch.totalNetPayoutPaise,
      },
      req,
    });

    return batch;
  }

  async listSettlementBatches() {
    return await prisma.settlementBatch.findMany({
      include: {
        _count: { select: { payouts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async exportSettlementBatch(batchId: string, format: 'csv' | 'json') {
    const batch = await prisma.settlementBatch.findUnique({
      where: { id: batchId },
      include: {
        payouts: {
          include: {
            farmer: { select: { id: true, name: true, email: true } },
            order: { select: { id: true, fulfillmentMode: true, produce: { select: { crop: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!batch) throw new Error('SETTLEMENT_NOT_FOUND');

    if (format === 'json') {
      return { contentType: 'application/json', filename: `${batch.batchCode}.json`, body: batch };
    }

    const headers = [
      'Batch Code',
      'Payout ID',
      'Order ID',
      'Crop',
      'Fulfillment Mode',
      'Farmer Name',
      'Farmer Email',
      'Status',
      'Gross (Paise)',
      'Gross (INR)',
      'Platform Commission (Paise)',
      'GST on Commission (Paise)',
      'Net Payout (Paise)',
      'Net Payout (INR)',
      'Transfer ID',
      'Transferred At',
    ];

    const lines = [headers.map(csvSafeCell).join(',')];
    for (const p of batch.payouts) {
      lines.push(
        [
          batch.batchCode,
          p.id,
          p.orderId,
          p.order.produce.crop,
          p.order.fulfillmentMode,
          p.farmer.name,
          p.farmer.email || '',
          p.status,
          p.grossAmountPaise,
          (p.grossAmountPaise / 100).toFixed(2),
          p.platformFeePaise,
          p.gstOnFeePaise,
          p.netPayoutPaise,
          (p.netPayoutPaise / 100).toFixed(2),
          p.providerTransferId || '',
          p.transferredAt ? p.transferredAt.toISOString() : '',
        ]
          .map(csvSafeCell)
          .join(',')
      );
    }

    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `${batch.batchCode}.csv`,
      body: lines.join('\r\n'),
    };
  }
}

export const payoutService = new PayoutService();
