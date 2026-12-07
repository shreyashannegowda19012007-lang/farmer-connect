import {
  AuditAction,
  EscrowEntryType,
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  ReconciliationStatus,
  RefundStatus,
  Role,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';

export interface ReconciliationSummaryReport {
  runId: string;
  checkedAt: string;
  status: ReconciliationStatus;
  balanced: boolean;
  totalPaymentsChecked: number;
  totalLedgerEntriesChecked: number;
  checkedPayoutsCount: number;
  checkedRefundsCount: number;
  totalCapturedPaise: number;
  totalEscrowLockedPaise: number;
  totalEscrowReleasedPaise: number;
  totalRefundedPaise: number;
  totalPayoutsPaise: number;
  discrepancyPaise: number;
  discrepancies: string[];
}

export class ReconciliationService {
  async runDailyReconciliation(triggeredBy = 'MANUAL', actorId?: string): Promise<ReconciliationSummaryReport> {
    const startedAt = new Date();
    const discrepancies: string[] = [];
    let discrepancyPaise = 0;

    const [payments, allLedgerEntries, payouts, refunds] = await Promise.all([
      prisma.payment.findMany({
        where: { status: { in: [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED] } },
        include: {
          order: { select: { id: true, status: true } },
          escrowEntries: true,
          refunds: {
            where: {
              status: { in: [RefundStatus.INITIATED, RefundStatus.PROCESSING, RefundStatus.PROCESSED] },
            },
          },
          farmerPayouts: {
            where: { status: { not: PayoutStatus.REVERSED } },
          },
        },
      }),
      prisma.escrowLedger.findMany(),
      prisma.farmerPayout.findMany({ include: { order: { select: { id: true, status: true } } } }),
      prisma.refund.findMany(),
    ]);

    // 1. Verify no order has > 1 active (PENDING / AUTHORIZED / CAPTURED) payment
    const activeOrdersCountRows = await prisma.$queryRaw<Array<{ orderId: string; cnt: bigint | number }>>`
      SELECT "orderId", COUNT(*) AS cnt
      FROM "Payment"
      WHERE "status" IN ('PENDING'::"PaymentStatus", 'AUTHORIZED'::"PaymentStatus", 'CAPTURED'::"PaymentStatus")
      GROUP BY "orderId"
      HAVING COUNT(*) > 1
    `;
    for (const dup of activeOrdersCountRows) {
      discrepancies.push(`Order ${dup.orderId} has ${Number(dup.cnt)} concurrent active payments`);
      discrepancyPaise += 1;
    }

    let totalCapturedPaise = 0;
    let totalEscrowLockedPaise = 0;
    let totalEscrowReleasedPaise = 0;
    let totalRefundedPaise = 0;
    let totalPayoutsPaise = 0;

    // 2. Payment <-> Escrow <-> Refund <-> Payout paise-exact invariants
    for (const payment of payments) {
      if (payment.amount <= 0) {
        discrepancies.push(`Payment ${payment.id}: invalid non-positive amount ${payment.amount}`);
        discrepancyPaise += Math.abs(payment.amount) + 1;
        continue;
      }

      totalCapturedPaise += payment.amount;
      totalRefundedPaise += payment.refundedAmountPaise;

      const locked = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_LOCKED);
      const released = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_RELEASED);
      const cancelled = payment.escrowEntries.find(e => e.entryType === EscrowEntryType.ESCROW_CANCELLED);

      if (locked) {
        totalEscrowLockedPaise += locked.amount;
        if (locked.amount !== payment.amount) {
          discrepancyPaise += Math.abs(locked.amount - payment.amount);
          discrepancies.push(
            `Payment ${payment.id}: locked escrow ${locked.amount} !== payment amount ${payment.amount}`
          );
        }
      }

      if (released) {
        totalEscrowReleasedPaise += released.amount;
        const expectedReleasable = locked ? locked.amount - payment.refundedAmountPaise : 0;
        if (!locked || released.amount !== expectedReleasable) {
          discrepancyPaise += Math.abs(released.amount - expectedReleasable);
          discrepancies.push(
            `Payment ${payment.id}: ESCROW_RELEASED (${released.amount}) !== locked - refunded (${expectedReleasable})`
          );
        }
        if (
          payment.order.status !== OrderStatus.DELIVERED &&
          payment.order.status !== OrderStatus.PICKED_UP
        ) {
          discrepancyPaise += released.amount;
          discrepancies.push(
            `Payment ${payment.id}: ESCROW_RELEASED on non-DELIVERED/PICKED_UP order ${payment.orderId} (${payment.order.status})`
          );
        }

        const payout = payment.farmerPayouts[0];
        if (!payout) {
          discrepancyPaise += released.amount;
          discrepancies.push(
            `Payment ${payment.id}: ESCROW_RELEASED missing corresponding FarmerPayout record`
          );
        } else if (payout.grossAmountPaise !== released.amount) {
          discrepancyPaise += Math.abs(payout.grossAmountPaise - released.amount);
          discrepancies.push(
            `Payment ${payment.id}: FarmerPayout gross ${payout.grossAmountPaise} !== ESCROW_RELEASED ${released.amount}`
          );
        }
      }

      if (cancelled) {
        if (!locked || cancelled.amount !== locked.amount) {
          const diff = locked ? Math.abs(cancelled.amount - locked.amount) : cancelled.amount;
          discrepancyPaise += diff;
          discrepancies.push(
            `Payment ${payment.id}: ESCROW_CANCELLED (${cancelled.amount}) mismatch with ESCROW_LOCKED`
          );
        }
      }

      if (released && cancelled) {
        discrepancyPaise += released.amount;
        discrepancies.push(
          `Payment ${payment.id}: conflicting ESCROW_RELEASED and ESCROW_CANCELLED entries exist`
        );
      }

      const refundSum = payment.refunds.reduce((s, r) => s + r.amountPaise, 0);
      const feeSum = payment.refunds.reduce((s, r) => s + r.cancellationFeePaise, 0);

      if (refundSum !== payment.refundedAmountPaise) {
        discrepancyPaise += Math.abs(refundSum - payment.refundedAmountPaise);
        discrepancies.push(
          `Payment ${payment.id}: Refund sum ${refundSum} !== payment.refundedAmountPaise ${payment.refundedAmountPaise}`
        );
      }

      if (payment.status === PaymentStatus.REFUNDED) {
        if (locked && !cancelled) {
          discrepancyPaise += locked.amount;
          discrepancies.push(
            `Payment ${payment.id}: REFUNDED with locked escrow missing ESCROW_CANCELLED`
          );
        }
        if (refundSum + feeSum !== payment.amount) {
          discrepancyPaise += Math.abs(payment.amount - (refundSum + feeSum));
          discrepancies.push(
            `Payment ${payment.id}: REFUNDED total (${refundSum} refund + ${feeSum} fee) !== payment.amount ${payment.amount}`
          );
        }
      }
    }

    // 3. FarmerPayout accounting math invariant
    for (const p of payouts) {
      if (p.status !== PayoutStatus.REVERSED) {
        totalPayoutsPaise += p.netPayoutPaise;
        if (p.platformFeePaise + p.gstOnFeePaise + p.netPayoutPaise !== p.grossAmountPaise) {
          discrepancyPaise += Math.abs(
            p.grossAmountPaise - (p.platformFeePaise + p.gstOnFeePaise + p.netPayoutPaise)
          );
          discrepancies.push(
            `FarmerPayout ${p.id}: commission + gst + net (${p.platformFeePaise}+${p.gstOnFeePaise}+${p.netPayoutPaise}) !== gross (${p.grossAmountPaise})`
          );
        }
        if (
          p.order.status !== OrderStatus.DELIVERED &&
          p.order.status !== OrderStatus.PICKED_UP
        ) {
          discrepancyPaise += p.grossAmountPaise;
          discrepancies.push(
            `FarmerPayout ${p.id}: exists on incomplete order ${p.orderId} (${p.order.status})`
          );
        }
      }
    }

    // 4. Orphaned Escrow / Refund / Payout guard on non-captured/non-refunded payments
    const orphanCountRows = await prisma.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT p."id", p."status"::text
      FROM "Payment" p
      WHERE p."status" IN ('PENDING'::"PaymentStatus", 'FAILED'::"PaymentStatus", 'CANCELLED'::"PaymentStatus")
        AND (
          EXISTS (SELECT 1 FROM "EscrowLedger" e WHERE e."paymentId" = p."id")
          OR EXISTS (SELECT 1 FROM "FarmerPayout" fp WHERE fp."paymentId" = p."id")
          OR EXISTS (SELECT 1 FROM "Refund" rf WHERE rf."paymentId" = p."id")
        )
    `;
    for (const orp of orphanCountRows) {
      discrepancies.push(`Payment ${orp.id} (${orp.status}) has orphaned escrow, payout, or refund rows`);
      discrepancyPaise += 1;
    }

    const balanced = discrepancies.length === 0 && discrepancyPaise === 0;
    const status = balanced
      ? ReconciliationStatus.MATCHED
      : ReconciliationStatus.DISCREPANCY_FOUND;
    const completedAt = new Date();

    const run = await prisma.reconciliationRun.create({
      data: {
        runDate: startedAt,
        status,
        checkedPaymentsCount: payments.length,
        checkedLedgerEntriesCount: allLedgerEntries.length,
        checkedPayoutsCount: payouts.length,
        checkedRefundsCount: refunds.length,
        totalCapturedPaise,
        totalEscrowLockedPaise,
        totalEscrowReleasedPaise,
        totalRefundedPaise,
        totalPayoutsPaise,
        discrepancyPaise,
        discrepancies,
        triggeredBy,
        startedAt,
        completedAt,
      },
    });

    await auditService.record({
      actorId: actorId || null,
      actorRole: actorId ? Role.ADMIN : null,
      action: balanced ? AuditAction.RECONCILIATION_RUN : AuditAction.RECONCILIATION_DISCREPANCY,
      entityType: 'ReconciliationRun',
      entityId: run.id,
      metadata: {
        status: run.status,
        discrepancyPaise,
        discrepancyCount: discrepancies.length,
        triggeredBy,
      },
    });

    return {
      runId: run.id,
      checkedAt: completedAt.toISOString(),
      status: run.status,
      balanced,
      totalPaymentsChecked: payments.length,
      totalLedgerEntriesChecked: allLedgerEntries.length,
      checkedPayoutsCount: payouts.length,
      checkedRefundsCount: refunds.length,
      totalCapturedPaise,
      totalEscrowLockedPaise,
      totalEscrowReleasedPaise,
      totalRefundedPaise,
      totalPayoutsPaise,
      discrepancyPaise,
      discrepancies,
    };
  }

  async listRecentRuns(limit = 30) {
    return await prisma.reconciliationRun.findMany({
      orderBy: { runDate: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
    });
  }
}

export const reconciliationService = new ReconciliationService();
