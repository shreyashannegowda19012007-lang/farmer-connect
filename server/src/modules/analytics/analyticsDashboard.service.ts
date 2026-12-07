import { Request } from 'express';
import { AuditAction, OrderStatus, PaymentStatus, Role } from '@prisma/client';
import { prisma, prismaRead } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';

export type WarehouseTable = 'events' | 'orders' | 'payments' | 'price_points';
export type WarehouseFormat = 'ndjson' | 'csv';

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

function clampDays(raw?: number): number {
  if (!raw || !Number.isFinite(raw)) return 30;
  return Math.max(1, Math.min(365, Math.round(raw)));
}

export class AnalyticsDashboardService {
  async getOverview(rawDays?: number) {
    const days = clampDays(rawDays);
    const now = new Date();
    const since = new Date(now.getTime() - days * 86400_000);
    const d1 = new Date(now.getTime() - 86400_000);
    const d7 = new Date(now.getTime() - 7 * 86400_000);

    const [
      totalEvents,
      dauRows,
      wauRows,
      mauRows,
      orders,
      paymentAgg,
      verifiedFarmers,
      activeVerifiedFarmers,
      latestEvaluations,
    ] = await Promise.all([
      prismaRead.analyticsEvent.count({ where: { createdAt: { gte: since } } }),
      prismaRead.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(DISTINCT "userId") AS c FROM "AnalyticsEvent"
        WHERE "userId" IS NOT NULL AND "createdAt" >= ${d1}
      `,
      prismaRead.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(DISTINCT "userId") AS c FROM "AnalyticsEvent"
        WHERE "userId" IS NOT NULL AND "createdAt" >= ${d7}
      `,
      prismaRead.$queryRaw<Array<{ c: bigint }>>`
        SELECT COUNT(DISTINCT "userId") AS c FROM "AnalyticsEvent"
        WHERE "userId" IS NOT NULL AND "createdAt" >= ${since}
      `,
      prismaRead.order.findMany({
        where: { createdAt: { gte: since } },
        select: { id: true, buyerId: true, status: true },
      }),
      prismaRead.payment.aggregate({
        where: {
          status: { in: [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED] },
          createdAt: { gte: since },
        },
        _sum: { amount: true, refundedAmountPaise: true },
        _count: { _all: true },
      }),
      prismaRead.user.count({
        where: {
          role: { in: [Role.FARMER, Role.FPO] },
          verificationStatus: 'VERIFIED',
          deletedAt: null,
        },
      }),
      prismaRead.user.count({
        where: {
          role: { in: [Role.FARMER, Role.FPO] },
          verificationStatus: 'VERIFIED',
          deletedAt: null,
          produce: { some: { updatedAt: { gte: since } } },
        },
      }),
      prismaRead.aiModelEvaluation.findMany({
        orderBy: { evaluatedAt: 'desc' },
        take: 25,
      }),
    ]);

    const buyerCounts = new Map<string, number>();
    let completedOrders = 0;
    for (const ord of orders) {
      buyerCounts.set(ord.buyerId, (buyerCounts.get(ord.buyerId) || 0) + 1);
      if (ord.status === OrderStatus.DELIVERED || ord.status === OrderStatus.PICKED_UP) {
        completedOrders += 1;
      }
    }
    const uniqueBuyers = buyerCounts.size;
    const repeatBuyers = Array.from(buyerCounts.values()).filter(c => c >= 2).length;
    const repeatBuyerRatePct = uniqueBuyers > 0 ? Number(((repeatBuyers * 100) / uniqueBuyers).toFixed(1)) : 0;
    const verifiedFarmerRetentionPct =
      verifiedFarmers > 0 ? Number(((activeVerifiedFarmers * 100) / verifiedFarmers).toFixed(1)) : 0;

    // Keep latest evaluation per featureName
    const evalByFeature: Record<string, (typeof latestEvaluations)[number]> = {};
    for (const ev of latestEvaluations) {
      if (!evalByFeature[ev.featureName]) {
        evalByFeature[ev.featureName] = ev;
      }
    }

    const grossGmvPaise = paymentAgg._sum.amount ?? 0;
    const refundedPaise = paymentAgg._sum.refundedAmountPaise ?? 0;

    return {
      windowDays: days,
      totalEvents,
      activeUsers: {
        dau: Number(dauRows[0]?.c ?? 0n),
        wau: Number(wauRows[0]?.c ?? 0n),
        mau: Number(mauRows[0]?.c ?? 0n),
      },
      ordersCount: orders.length,
      completedOrdersCount: completedOrders,
      grossGmvPaise,
      netGmvPaise: Math.max(0, grossGmvPaise - refundedPaise),
      cohortRetention: {
        uniqueBuyers,
        repeatBuyers,
        repeatBuyerRatePct,
        verifiedFarmers,
        activeVerifiedFarmers,
        verifiedFarmerRetentionPct,
      },
      latestAiEvaluations: Object.values(evalByFeature),
    };
  }

  async getFunnels(rawDays?: number) {
    const days = clampDays(rawDays);
    const since = new Date(Date.now() - days * 86400_000);

    const grouped = await prisma.analyticsEvent.groupBy({
      by: ['eventName'],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    });

    const countMap = new Map<string, number>();
    for (const row of grouped) {
      countMap.set(row.eventName, row._count._all);
    }

    const buildFunnel = (steps: Array<{ key: string; label: string }>) => {
      const topCount = Math.max(1, countMap.get(steps[0].key) || 0);
      return steps.map((s, idx) => {
        const count = countMap.get(s.key) || 0;
        const prevCount = idx === 0 ? count : countMap.get(steps[idx - 1].key) || 0;
        const stepConversionPct = idx === 0 ? 100 : prevCount > 0 ? Number(((count * 100) / prevCount).toFixed(1)) : 0;
        const overallConversionPct = countMap.get(steps[0].key)
          ? Number(((count * 100) / topCount).toFixed(1))
          : 0;
        return {
          step: s.key,
          label: s.label,
          count,
          stepConversionPct,
          overallConversionPct,
        };
      });
    };

    const supplyFunnel = buildFunnel([
      { key: 'signup_completed', label: 'Account Signups' },
      { key: 'kyc_submitted', label: 'KYC Submitted' },
      { key: 'kyc_approved', label: 'KYC Approved' },
      { key: 'produce_listed', label: 'Produce Listed' },
      { key: 'order_completed', label: 'Orders Completed' },
    ]);

    const demandFunnel = buildFunnel([
      { key: 'trip_created', label: 'Trips Planned' },
      { key: 'corridor_searched', label: 'Corridor Searches' },
      { key: 'cart_reserved', label: 'Cart Locks' },
      { key: 'booking_checked_out', label: 'Bookings Checked Out' },
      { key: 'payment_captured', label: 'Payments Captured' },
      { key: 'handover_completed', label: 'Handovers Completed' },
    ]);

    return { windowDays: days, supplyFunnel, demandFunnel };
  }

  async getCropPerformance(rawDays?: number) {
    const days = clampDays(rawDays);
    const since = new Date(Date.now() - days * 86400_000);

    const [orders, availableProduce] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: since } },
        select: {
          id: true,
          status: true,
          agreedQuantity: true,
          agreedPrice: true,
          fulfillmentMode: true,
          produce: { select: { crop: true } },
        },
      }),
      prisma.produce.groupBy({
        by: ['crop'],
        where: { status: 'AVAILABLE', quantity: { gt: 0 } },
        _sum: { quantity: true },
      }),
    ]);

    const supplyByCrop = new Map<string, number>();
    for (const s of availableProduce) {
      const norm = s.crop.trim().toLowerCase();
      supplyByCrop.set(norm, (supplyByCrop.get(norm) || 0) + (s._sum.quantity || 0));
    }

    const stats = new Map<
      string,
      {
        crop: string;
        ordersCount: number;
        completedCount: number;
        noShowCount: number;
        totalVolumeKg: number;
        gmvPaise: number;
      }
    >();

    for (const o of orders) {
      const display = o.produce?.crop?.trim() || 'Other';
      const key = display.toLowerCase();
      const entry = stats.get(key) || {
        crop: display,
        ordersCount: 0,
        completedCount: 0,
        noShowCount: 0,
        totalVolumeKg: 0,
        gmvPaise: 0,
      };
      entry.ordersCount += 1;
      if (o.status === OrderStatus.DELIVERED || o.status === OrderStatus.PICKED_UP) {
        entry.completedCount += 1;
        entry.totalVolumeKg += o.agreedQuantity;
        entry.gmvPaise += Math.round(o.agreedQuantity * o.agreedPrice * 100);
      } else if (o.status === OrderStatus.NO_SHOW) {
        entry.noShowCount += 1;
      }
      stats.set(key, entry);
    }

    const crops = Array.from(stats.values())
      .map(c => ({
        crop: c.crop,
        ordersCount: c.ordersCount,
        completedCount: c.completedCount,
        noShowCount: c.noShowCount,
        totalVolumeKg: Number(c.totalVolumeKg.toFixed(2)),
        gmvPaise: c.gmvPaise,
        avgPricePaisePerKg: c.totalVolumeKg > 0 ? Math.round(c.gmvPaise / c.totalVolumeKg) : 0,
        completionRatePct:
          c.ordersCount > 0 ? Number(((c.completedCount * 100) / c.ordersCount).toFixed(1)) : 0,
        noShowRatePct:
          c.ordersCount > 0 ? Number(((c.noShowCount * 100) / c.ordersCount).toFixed(1)) : 0,
        activeSupplyKg: Number((supplyByCrop.get(c.crop.toLowerCase()) || 0).toFixed(2)),
      }))
      .sort((a, b) => b.gmvPaise - a.gmvPaise || b.ordersCount - a.ordersCount);

    return { windowDays: days, crops };
  }

  async exportWarehouseData(params: {
    table: WarehouseTable;
    format: WarehouseFormat;
    since?: Date;
    actorId?: string | null;
    req?: Request;
  }): Promise<{ contentType: string; filename: string; body: string; rowCount: number }> {
    const sinceFilter = params.since ? { gte: params.since } : undefined;
    let rows: Array<Record<string, unknown>> = [];

    if (params.table === 'events') {
      const items = await prisma.analyticsEvent.findMany({
        where: sinceFilter ? { createdAt: sinceFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 5000,
        select: {
          id: true,
          eventName: true,
          userId: true,
          role: true,
          corridorCode: true,
          entityType: true,
          entityId: true,
          createdAt: true,
        },
      });
      rows = items.map(r => ({
        id: r.id,
        eventName: r.eventName,
        userIdHash: r.userId,
        role: r.role,
        corridorCode: r.corridorCode,
        entityType: r.entityType,
        entityId: r.entityId,
        createdAt: r.createdAt.toISOString(),
      }));
    } else if (params.table === 'orders') {
      const items = await prisma.order.findMany({
        where: sinceFilter ? { createdAt: sinceFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 5000,
        select: {
          id: true,
          status: true,
          fulfillmentMode: true,
          agreedQuantity: true,
          agreedPrice: true,
          createdAt: true,
          produce: { select: { crop: true, qualityGrade: true, unit: true } },
        },
      });
      rows = items.map(o => ({
        orderId: o.id,
        status: o.status,
        fulfillmentMode: o.fulfillmentMode,
        crop: o.produce?.crop || null,
        qualityGrade: o.produce?.qualityGrade || null,
        unit: o.produce?.unit || 'KG',
        agreedQuantity: o.agreedQuantity,
        agreedPriceRupees: o.agreedPrice,
        grossPaise: Math.round(o.agreedQuantity * o.agreedPrice * 100),
        createdAt: o.createdAt.toISOString(),
      }));
    } else if (params.table === 'payments') {
      const items = await prisma.payment.findMany({
        where: sinceFilter ? { createdAt: sinceFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 5000,
        select: {
          id: true,
          orderId: true,
          amount: true,
          refundedAmountPaise: true,
          platformFeePaise: true,
          gstOnFeePaise: true,
          currency: true,
          status: true,
          provider: true,
          createdAt: true,
        },
      });
      rows = items.map(p => ({
        paymentId: p.id,
        orderId: p.orderId,
        amountPaise: p.amount,
        refundedAmountPaise: p.refundedAmountPaise,
        platformFeePaise: p.platformFeePaise,
        gstOnFeePaise: p.gstOnFeePaise,
        currency: p.currency,
        status: p.status,
        provider: p.provider,
        createdAt: p.createdAt.toISOString(),
      }));
    } else if (params.table === 'price_points') {
      const items = await prisma.marketPricePoint.findMany({
        where: sinceFilter ? { recordedDate: sinceFilter } : undefined,
        orderBy: { recordedDate: 'desc' },
        take: 5000,
      });
      rows = items.map(p => ({
        id: p.id,
        crop: p.crop,
        grade: p.grade,
        region: p.region,
        corridorCode: p.corridorCode,
        pricePaisePerKg: p.pricePaisePerKg,
        volumeKg: p.volumeKg,
        source: p.source,
        recordedDate: p.recordedDate.toISOString(),
      }));
    }

    await auditService.record({
      actorId: params.actorId || null,
      actorRole: params.actorId ? Role.ADMIN : null,
      action: AuditAction.WAREHOUSE_EXPORT_RUN,
      entityType: 'WarehouseExport',
      metadata: { table: params.table, format: params.format, rowCount: rows.length },
      req: params.req,
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    if (params.format === 'csv') {
      const headers = rows.length > 0 ? Object.keys(rows[0]) : ['empty'];
      const lines = [
        headers.join(','),
        ...rows.map(row => headers.map(h => csvSafeCell(row[h])).join(',')),
      ];
      return {
        contentType: 'text/csv; charset=utf-8',
        filename: `farmer-connect-${params.table}-${dateTag}.csv`,
        body: lines.join('\n'),
        rowCount: rows.length,
      };
    }

    return {
      contentType: 'application/x-ndjson; charset=utf-8',
      filename: `farmer-connect-${params.table}-${dateTag}.ndjson`,
      body: rows.map(r => JSON.stringify(r)).join('\n'),
      rowCount: rows.length,
    };
  }
}

export const analyticsDashboardService = new AnalyticsDashboardService();
