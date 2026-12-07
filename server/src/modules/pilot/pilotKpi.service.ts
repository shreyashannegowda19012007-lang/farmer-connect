import { Request } from 'express';
import {
  AuditAction,
  DisputeStatus,
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  Role,
  SupportTicketStatus,
  VerificationStatus,
} from '@prisma/client';
import { prisma, prismaRead } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { pilotConfigService } from './pilotConfig.service';

const DEFAULT_CORRIDOR_CODE = 'BLR_MYS_NH275';

function csvSafeCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function serializeSnapshot(s: {
  id: string;
  corridorId: string;
  snapshotDate: Date;
  activeVerifiedFarmers: number;
  bookingsCount30d: number;
  pickupCompletedCount: number;
  pickupEligibleCount: number;
  pickupCompletionRateBps: number;
  noShowCount: number;
  noShowRateBps: number;
  paymentSucceededCount: number;
  paymentAttemptedCount: number;
  paymentSuccessRateBps: number;
  payoutOnTimeCount: number;
  payoutTotalCount: number;
  payoutSlaRateBps: number;
  averageAppRating: number;
  openSupportTickets: number;
  openDisputes: number;
  gmvPaise: bigint;
  platformRevenuePaise: bigint;
  refundedPaise: bigint;
  allTargetsMet: boolean;
  createdAt: Date;
}) {
  return {
    ...s,
    snapshotDate: s.snapshotDate.toISOString(),
    createdAt: s.createdAt.toISOString(),
    gmvPaise: Number(s.gmvPaise),
    platformRevenuePaise: Number(s.platformRevenuePaise),
    refundedPaise: Number(s.refundedPaise),
  };
}

export class PilotKpiService {
  async computeLiveMetrics(corridorCode = DEFAULT_CORRIDOR_CODE) {
    const cleanCode = corridorCode.trim().toUpperCase();
    const isAll = cleanCode === 'ALL';
    const primaryOrTargetCorridor = isAll
      ? await prismaRead.pilotCorridor.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } })
      : await prismaRead.pilotCorridor.findUnique({ where: { code: cleanCode } });
    if (!primaryOrTargetCorridor) throw new Error('CORRIDOR_NOT_FOUND');

    const corridor = isAll
      ? {
          ...primaryOrTargetCorridor,
          code: 'ALL',
          name: 'All Active Corridors (Aggregated)',
        }
      : primaryOrTargetCorridor;

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400_000);
    const slaMs = corridor.payoutSlaHours * 3600_000;

    const [
      activeVerifiedFarmers,
      bookingsCount30d,
      pickupCompletedCount,
      noShowCount,
      postConfirmCancelledCount,
      paymentSucceededAgg,
      paymentFailedCount,
      payouts,
      reviewAgg,
      openSupportTickets,
      openDisputes,
      historicalSnapshotsRaw,
      corridorsBreakdown,
    ] = await Promise.all([
      prismaRead.user.count({
        where: {
          role: { in: [Role.FARMER, Role.FPO] },
          verificationStatus: VerificationStatus.VERIFIED,
          isSuspended: false,
          deletedAt: null,
        },
      }),
      prismaRead.order.count({
        where: { createdAt: { gte: thirtyDaysAgo } },
      }),
      prismaRead.order.count({
        where: { status: { in: [OrderStatus.PICKED_UP, OrderStatus.DELIVERED] } },
      }),
      prismaRead.order.count({
        where: { status: OrderStatus.NO_SHOW },
      }),
      prismaRead.order.count({
        where: {
          status: OrderStatus.CANCELLED,
          events: {
            some: {
              status: {
                in: [
                  OrderStatus.CONFIRMED,
                  OrderStatus.PROCESSING,
                  OrderStatus.PICKUP,
                  OrderStatus.READY_FOR_PICKUP,
                  OrderStatus.IN_TRANSIT,
                ],
              },
            },
          },
        },
      }),
      prismaRead.payment.aggregate({
        where: { status: { in: [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED] } },
        _count: { _all: true },
        _sum: { amount: true, refundedAmountPaise: true },
      }),
      prismaRead.payment.count({
        where: { status: PaymentStatus.FAILED },
      }),
      prismaRead.farmerPayout.findMany({
        where: { status: { not: PayoutStatus.REVERSED } },
        select: {
          status: true,
          platformFeePaise: true,
          gstOnFeePaise: true,
          scheduledFor: true,
          transferredAt: true,
        },
      }),
      prismaRead.review.aggregate({
        where: { isHidden: false },
        _avg: { rating: true },
        _count: { rating: true },
      }),
      prismaRead.supportTicket.count({
        where: {
          status: {
            in: [
              SupportTicketStatus.OPEN,
              SupportTicketStatus.IN_PROGRESS,
              SupportTicketStatus.WAITING_ON_USER,
            ],
          },
        },
      }),
      prismaRead.dispute.count({
        where: {
          status: {
            in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.AWAITING_EVIDENCE],
          },
        },
      }),
      prismaRead.pilotDailyMetricSnapshot.findMany({
        where: isAll ? undefined : { corridorId: primaryOrTargetCorridor.id },
        orderBy: { snapshotDate: 'desc' },
        take: 30,
      }),
      pilotConfigService.listPublicCorridors(),
    ]);

    const pickupEligibleCount = pickupCompletedCount + noShowCount + postConfirmCancelledCount;
    const pickupCompletionRateBps =
      pickupEligibleCount > 0 ? Math.round((pickupCompletedCount * 10000) / pickupEligibleCount) : 0;

    const routeTotal = pickupCompletedCount + noShowCount;
    const noShowRateBps = routeTotal > 0 ? Math.round((noShowCount * 10000) / routeTotal) : 0;

    const paymentSucceededCount = paymentSucceededAgg._count._all;
    const paymentAttemptedCount = paymentSucceededCount + paymentFailedCount;
    const paymentSuccessRateBps =
      paymentAttemptedCount > 0 ? Math.round((paymentSucceededCount * 10000) / paymentAttemptedCount) : 0;

    let payoutTotalCount = 0;
    let payoutOnTimeCount = 0;
    let platformCommissionPaise = 0;
    let gstCollectedPaise = 0;

    for (const p of payouts) {
      platformCommissionPaise += p.platformFeePaise;
      gstCollectedPaise += p.gstOnFeePaise;

      if (p.status === PayoutStatus.TRANSFERRED && p.transferredAt) {
        payoutTotalCount++;
        const deltaMs = p.transferredAt.getTime() - p.scheduledFor.getTime();
        if (deltaMs <= slaMs) {
          payoutOnTimeCount++;
        }
      } else if (
        (p.status === PayoutStatus.SCHEDULED || p.status === PayoutStatus.FAILED) &&
        now.getTime() - p.scheduledFor.getTime() > slaMs
      ) {
        payoutTotalCount++;
      }
    }

    const payoutSlaRateBps =
      payoutTotalCount > 0 ? Math.round((payoutOnTimeCount * 10000) / payoutTotalCount) : 10000;

    const averageAppRating =
      reviewAgg._count.rating > 0 ? Number((reviewAgg._avg.rating ?? 0).toFixed(2)) : 0;

    const gmvPaise = paymentSucceededAgg._sum.amount ?? 0;
    const refundedPaise = paymentSucceededAgg._sum.refundedAmountPaise ?? 0;
    const netGmvPaise = Math.max(0, gmvPaise - refundedPaise);
    const averageBasketPaise =
      paymentSucceededCount > 0 ? Math.round(gmvPaise / paymentSucceededCount) : 0;
    const estimatedGatewayFeePaise = Number((BigInt(gmvPaise) * 200n + 5000n) / 10000n);
    const netContributionMarginPaise = platformCommissionPaise - estimatedGatewayFeePaise;

    const targets = {
      activeVerifiedFarmers: {
        current: activeVerifiedFarmers,
        target: corridor.targetVerifiedFarmers,
        status: activeVerifiedFarmers >= corridor.targetVerifiedFarmers ? 'PASS' : 'BELOW_TARGET',
      },
      bookings30d: {
        current: bookingsCount30d,
        target: corridor.targetMonthlyBookings,
        status: bookingsCount30d >= corridor.targetMonthlyBookings ? 'PASS' : 'BELOW_TARGET',
      },
      pickupCompletion: {
        currentBps: pickupCompletionRateBps,
        targetBps: corridor.targetPickupCompletionBps,
        status: pickupCompletionRateBps >= corridor.targetPickupCompletionBps ? 'PASS' : 'BELOW_TARGET',
      },
      paymentSuccess: {
        currentBps: paymentSuccessRateBps,
        targetBps: corridor.targetPaymentSuccessBps,
        status: paymentSuccessRateBps >= corridor.targetPaymentSuccessBps ? 'PASS' : 'BELOW_TARGET',
      },
      payoutSla: {
        currentBps: payoutSlaRateBps,
        targetBps: corridor.targetPayoutSlaBps,
        status: payoutSlaRateBps >= corridor.targetPayoutSlaBps ? 'PASS' : 'BELOW_TARGET',
      },
      appRating: {
        current: averageAppRating,
        target: corridor.targetAppRating,
        reviewCount: reviewAgg._count.rating,
        status: averageAppRating >= corridor.targetAppRating ? 'PASS' : 'BELOW_TARGET',
      },
    };

    const allTargetsMet = Object.values(targets).every(t => t.status === 'PASS');

    const last28Snapshots = historicalSnapshotsRaw.slice(0, 28);
    const fourWeekExitCriteriaMet =
      last28Snapshots.length >= 28 && last28Snapshots.every(s => s.allTargetsMet);

    return {
      corridor,
      liveKpis: {
        activeVerifiedFarmers,
        bookingsCount30d,
        pickupCompletedCount,
        pickupEligibleCount,
        pickupCompletionRateBps,
        noShowCount,
        noShowRateBps,
        paymentSucceededCount,
        paymentAttemptedCount,
        paymentSuccessRateBps,
        payoutOnTimeCount,
        payoutTotalCount,
        payoutSlaRateBps,
        averageAppRating,
        reviewCount: reviewAgg._count.rating,
        openSupportTickets,
        openDisputes,
        allTargetsMet,
        fourWeekExitCriteriaMet,
      },
      targets,
      unitEconomics: {
        gmvPaise,
        refundedPaise,
        netGmvPaise,
        averageBasketPaise,
        platformCommissionPaise,
        gstCollectedPaise,
        estimatedGatewayFeePaise,
        netContributionMarginPaise,
      },
      snapshots: historicalSnapshotsRaw.map(serializeSnapshot).reverse(),
      corridorsBreakdown,
    };
  }

  async generateDailySnapshot(corridorCode = DEFAULT_CORRIDOR_CODE, actorId?: string, req?: Request) {
    const dashboard = await this.computeLiveMetrics(corridorCode);
    const snapshotDate = new Date();
    snapshotDate.setUTCHours(0, 0, 0, 0);

    const k = dashboard.liveKpis;
    const ue = dashboard.unitEconomics;

    const saved = await prisma.pilotDailyMetricSnapshot.upsert({
      where: {
        corridorId_snapshotDate: {
          corridorId: dashboard.corridor.id,
          snapshotDate,
        },
      },
      update: {
        activeVerifiedFarmers: k.activeVerifiedFarmers,
        bookingsCount30d: k.bookingsCount30d,
        pickupCompletedCount: k.pickupCompletedCount,
        pickupEligibleCount: k.pickupEligibleCount,
        pickupCompletionRateBps: k.pickupCompletionRateBps,
        noShowCount: k.noShowCount,
        noShowRateBps: k.noShowRateBps,
        paymentSucceededCount: k.paymentSucceededCount,
        paymentAttemptedCount: k.paymentAttemptedCount,
        paymentSuccessRateBps: k.paymentSuccessRateBps,
        payoutOnTimeCount: k.payoutOnTimeCount,
        payoutTotalCount: k.payoutTotalCount,
        payoutSlaRateBps: k.payoutSlaRateBps,
        averageAppRating: k.averageAppRating,
        openSupportTickets: k.openSupportTickets,
        openDisputes: k.openDisputes,
        gmvPaise: BigInt(ue.gmvPaise),
        platformRevenuePaise: BigInt(ue.platformCommissionPaise),
        refundedPaise: BigInt(ue.refundedPaise),
        allTargetsMet: k.allTargetsMet,
      },
      create: {
        corridorId: dashboard.corridor.id,
        snapshotDate,
        activeVerifiedFarmers: k.activeVerifiedFarmers,
        bookingsCount30d: k.bookingsCount30d,
        pickupCompletedCount: k.pickupCompletedCount,
        pickupEligibleCount: k.pickupEligibleCount,
        pickupCompletionRateBps: k.pickupCompletionRateBps,
        noShowCount: k.noShowCount,
        noShowRateBps: k.noShowRateBps,
        paymentSucceededCount: k.paymentSucceededCount,
        paymentAttemptedCount: k.paymentAttemptedCount,
        paymentSuccessRateBps: k.paymentSuccessRateBps,
        payoutOnTimeCount: k.payoutOnTimeCount,
        payoutTotalCount: k.payoutTotalCount,
        payoutSlaRateBps: k.payoutSlaRateBps,
        averageAppRating: k.averageAppRating,
        openSupportTickets: k.openSupportTickets,
        openDisputes: k.openDisputes,
        gmvPaise: BigInt(ue.gmvPaise),
        platformRevenuePaise: BigInt(ue.platformCommissionPaise),
        refundedPaise: BigInt(ue.refundedPaise),
        allTargetsMet: k.allTargetsMet,
      },
    });

    await auditService.record({
      actorId: actorId || null,
      actorRole: actorId ? Role.ADMIN : null,
      action: AuditAction.KPI_SNAPSHOT_GENERATED,
      entityType: 'PilotDailyMetricSnapshot',
      entityId: saved.id,
      metadata: {
        corridorCode: dashboard.corridor.code,
        snapshotDate: snapshotDate.toISOString(),
        allTargetsMet: k.allTargetsMet,
      },
      req,
    });

    return serializeSnapshot(saved);
  }

  async exportDigest(format: 'csv' | 'json', corridorCode = DEFAULT_CORRIDOR_CODE) {
    const dashboard = await this.computeLiveMetrics(corridorCode);
    if (format === 'json') {
      return { contentType: 'application/json', body: JSON.stringify(dashboard, null, 2) };
    }

    const header = [
      'snapshotDate',
      'activeVerifiedFarmers',
      'bookingsCount30d',
      'pickupCompletionRatePct',
      'paymentSuccessRatePct',
      'payoutSlaRatePct',
      'averageAppRating',
      'openSupportTickets',
      'openDisputes',
      'gmvInr',
      'platformRevenueInr',
      'refundedInr',
      'allTargetsMet',
    ].join(',');

    const k = dashboard.liveKpis;
    const ue = dashboard.unitEconomics;
    const liveRow = [
      new Date().toISOString().slice(0, 10) + ' (LIVE)',
      k.activeVerifiedFarmers,
      k.bookingsCount30d,
      (k.pickupCompletionRateBps / 100).toFixed(2),
      (k.paymentSuccessRateBps / 100).toFixed(2),
      (k.payoutSlaRateBps / 100).toFixed(2),
      k.averageAppRating.toFixed(2),
      k.openSupportTickets,
      k.openDisputes,
      (ue.gmvPaise / 100).toFixed(2),
      (ue.platformCommissionPaise / 100).toFixed(2),
      (ue.refundedPaise / 100).toFixed(2),
      k.allTargetsMet,
    ]
      .map(csvSafeCell)
      .join(',');

    const historyRows = dashboard.snapshots.map(s =>
      [
        s.snapshotDate.slice(0, 10),
        s.activeVerifiedFarmers,
        s.bookingsCount30d,
        (s.pickupCompletionRateBps / 100).toFixed(2),
        (s.paymentSuccessRateBps / 100).toFixed(2),
        (s.payoutSlaRateBps / 100).toFixed(2),
        s.averageAppRating.toFixed(2),
        s.openSupportTickets,
        s.openDisputes,
        (s.gmvPaise / 100).toFixed(2),
        (s.platformRevenuePaise / 100).toFixed(2),
        (s.refundedPaise / 100).toFixed(2),
        s.allTargetsMet,
      ]
        .map(csvSafeCell)
        .join(',')
    );

    return {
      contentType: 'text/csv; charset=utf-8',
      body: [header, liveRow, ...historyRows].join('\n'),
    };
  }
}

export const pilotKpiService = new PilotKpiService();
