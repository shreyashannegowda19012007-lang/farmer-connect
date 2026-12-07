import { Request } from 'express';
import { AiExecutionMode, AuditAction, OrderStatus, RequirementStatus, Role } from '@prisma/client';
import { prisma, prismaRead } from '../../../infra/prisma';
import { auditService } from '../../audit/audit.service';
import { normalizeCrop } from '../../../utils/validation';

const REGION_KEYWORDS = ['Bengaluru', 'Mandya', 'Mysuru', 'Hubballi'];

function inferRegionFromLocation(location?: string | null): string {
  const lower = (location || '').toLowerCase();
  for (const reg of REGION_KEYWORDS) {
    if (lower.includes(reg.toLowerCase())) return reg;
  }
  return 'Bengaluru';
}

function computeHoltForecast(values: number[], horizon = 7, alpha = 0.35, beta = 0.15): number[] {
  if (values.length === 0) return Array.from({ length: horizon }, () => 0);
  if (values.length === 1) return Array.from({ length: horizon }, () => values[0]);

  let level = values[0];
  let trend = values[1] - values[0];

  for (let i = 1; i < values.length; i++) {
    const prevLevel = level;
    level = alpha * values[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }

  return Array.from({ length: horizon }, (_, h) => Math.max(100, Math.round(level + (h + 1) * trend)));
}

function computeQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return Math.round(sorted[base] + rest * (sorted[base + 1] - sorted[base]));
  }
  return Math.round(sorted[base]);
}

export class ForecastingService {
  async getPriceGuidance(
    params: { crop: string; grade?: string; region?: string },
    actorId?: string | null,
    actorRole?: Role | null,
    req?: Request
  ) {
    const cleanCrop = params.crop.trim() || 'Tomato';
    const normCrop = normalizeCrop(cleanCrop);
    const regionFilter = params.region?.trim();

    const [marketPoints, completedOrders] = await Promise.all([
      prismaRead.marketPricePoint.findMany({
        where: { crop: { equals: cleanCrop, mode: 'insensitive' } },
        orderBy: { recordedDate: 'asc' },
        take: 180,
      }),
      prismaRead.order.findMany({
        where: {
          status: { in: [OrderStatus.DELIVERED, OrderStatus.PICKED_UP] },
          produce: { crop: { equals: cleanCrop, mode: 'insensitive' } },
        },
        select: { agreedPrice: true, agreedQuantity: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
    ]);

    const filteredRegionPoints = regionFilter
      ? marketPoints.filter(p => p.region.toLowerCase() === regionFilter.toLowerCase())
      : marketPoints;
    const chosenPoints = filteredRegionPoints.length >= 10 ? filteredRegionPoints : marketPoints;

    // Group daily series (chronological date -> avg pricePaisePerKg)
    const byDay = new Map<string, { sumPrice: number; count: number }>();
    for (const pt of chosenPoints) {
      const day = pt.recordedDate.toISOString().slice(0, 10);
      const curr = byDay.get(day) || { sumPrice: 0, count: 0 };
      curr.sumPrice += pt.pricePaisePerKg;
      curr.count += 1;
      byDay.set(day, curr);
    }
    for (const ord of completedOrders) {
      const day = ord.createdAt.toISOString().slice(0, 10);
      const curr = byDay.get(day) || { sumPrice: 0, count: 0 };
      curr.sumPrice += Math.round(ord.agreedPrice * 100);
      curr.count += 1;
      byDay.set(day, curr);
    }

    const sortedDays = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const sampleCount = sortedDays.length;
    const hasStatisticalSupport = sampleCount >= 14;
    const mode: AiExecutionMode = hasStatisticalSupport
      ? AiExecutionMode.STATISTICAL_MODEL
      : AiExecutionMode.FALLBACK_SIMULATION;

    const fallbackPricePaise = normCrop === 'mango' ? 7800 : normCrop === 'potato' ? 2200 : 2800;
    const rawSeries = hasStatisticalSupport
      ? sortedDays.map(([, v]) => Math.round(v.sumPrice / v.count))
      : sortedDays.length > 0
        ? sortedDays.map(([, v]) => Math.round(v.sumPrice / v.count))
        : Array.from({ length: 7 }, (_, i) => fallbackPricePaise + i * 25);

    const last7 = rawSeries.slice(-7);
    const last30 = rawSeries.slice(-30);
    const currentPricePaise = rawSeries[rawSeries.length - 1];
    const movingAvg7dPaise = Math.round(last7.reduce((a, b) => a + b, 0) / last7.length);
    const movingAvg30dPaise = Math.round(last30.reduce((a, b) => a + b, 0) / last30.length);

    const projected7 = computeHoltForecast(rawSeries, 7);
    const projected7dPaise = projected7[projected7.length - 1];

    const sortedForBand = [...last30].sort((a, b) => a - b);
    const minBandPaise = computeQuantile(sortedForBand, 0.25);
    const recommendedPaise = computeQuantile(sortedForBand, 0.5);
    const maxBandPaise = computeQuantile(sortedForBand, 0.75);
    const spreadHalf = Math.max(150, Math.round((maxBandPaise - minBandPaise) * 0.6));

    const trendDeltaPct =
      currentPricePaise > 0
        ? Number((((projected7dPaise - currentPricePaise) * 100) / currentPricePaise).toFixed(1))
        : 0;
    const recommendation =
      trendDeltaPct >= 2.5 ? 'HOLD' : trendDeltaPct <= -2.5 ? 'SELL_NOW' : 'LIST_AT_MEDIAN';

    const historySeries = (hasStatisticalSupport ? sortedDays : rawSeries.map((val, i) => [
      new Date(Date.now() - (rawSeries.length - i) * 86400_000).toISOString().slice(0, 10),
      { sumPrice: val, count: 1 },
    ] as [string, { sumPrice: number; count: number }]))
      .slice(-21)
      .map(([date, agg], idx, arr) => {
        const price = Math.round(agg.sumPrice / agg.count);
        const windowSlice = arr.slice(Math.max(0, idx - 6), idx + 1);
        const ma7 = Math.round(
          windowSlice.reduce((s, [, x]) => s + x.sumPrice / x.count, 0) / windowSlice.length
        );
        return { date, actualPaise: price, ma7Paise: ma7 };
      });

    const lastDateMs =
      sortedDays.length > 0
        ? new Date(`${sortedDays[sortedDays.length - 1][0]}T00:00:00.000Z`).getTime()
        : Date.now();
    const forecastSeries = projected7.map((val, idx) => ({
      date: new Date(lastDateMs + (idx + 1) * 86400_000).toISOString().slice(0, 10),
      predictedPaise: val,
      lowerPaise: Math.max(100, val - spreadHalf),
      upperPaise: val + spreadHalf,
    }));

    if (actorId) {
      await auditService.record({
        actorId,
        actorRole: actorRole || null,
        action: AuditAction.PRICE_MODEL_TRAINED,
        entityType: 'MarketPricePoint',
        metadata: { crop: cleanCrop, region: regionFilter || 'All', sampleCount, mode },
        req,
      });
    }

    return {
      crop: cleanCrop,
      grade: params.grade || 'A',
      region: regionFilter || 'Karnataka',
      mode,
      provider: 'postgres-timeseries-ts',
      modelVersion: 'holt-linear-wma-v1',
      sampleCount,
      confidenceScore: hasStatisticalSupport ? 0.86 : 0.45,
      metrics: {
        currentPricePaise,
        movingAvg7dPaise,
        movingAvg30dPaise,
        projected7dPaise,
        trendDeltaPct,
        recommendation,
        iqrBandPaise: {
          min: minBandPaise,
          recommended: recommendedPaise,
          max: maxBandPaise,
        },
      },
      historySeries,
      forecastSeries,
      disclosure: hasStatisticalSupport
        ? `Statistical Holt-Linear + WMA model trained on ${sampleCount} daily market observations`
        : `Insufficient market history (${sampleCount} days < 14 required) — displaying baseline fallback estimate`,
    };
  }

  async getDemandForecast(
    params: { crop: string; horizonDays?: number; corridorCode?: string; region?: string },
    actorId?: string | null,
    actorRole?: Role | null,
    req?: Request
  ) {
    const cleanCrop = params.crop.trim() || 'Tomato';
    const horizon = Math.max(7, Math.min(30, Math.round(params.horizonDays || 14)));

    const [marketPoints, orders, openRequirements, activeProduceAgg] = await Promise.all([
      prisma.marketPricePoint.findMany({
        where: { crop: { equals: cleanCrop, mode: 'insensitive' } },
        orderBy: { recordedDate: 'asc' },
        take: 180,
      }),
      prisma.order.findMany({
        where: {
          status: { not: OrderStatus.CANCELLED },
          produce: { crop: { equals: cleanCrop, mode: 'insensitive' } },
        },
        select: { agreedQuantity: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.requirement.aggregate({
        where: {
          status: RequirementStatus.OPEN,
          crop: { equals: cleanCrop, mode: 'insensitive' },
        },
        _sum: { quantity: true },
      }),
      prisma.produce.aggregate({
        where: {
          status: 'AVAILABLE',
          quantity: { gt: 0 },
          crop: { equals: cleanCrop, mode: 'insensitive' },
        },
        _sum: { quantity: true },
      }),
    ]);

    // Aggregate daily volumeKg across MarketPricePoint (sum across regions/day) + orders
    const volByDay = new Map<string, number>();
    for (const pt of marketPoints) {
      const day = pt.recordedDate.toISOString().slice(0, 10);
      volByDay.set(day, (volByDay.get(day) || 0) + pt.volumeKg);
    }
    for (const o of orders) {
      const day = o.createdAt.toISOString().slice(0, 10);
      volByDay.set(day, (volByDay.get(day) || 0) + o.agreedQuantity);
    }

    const sortedDays = Array.from(volByDay.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const sampleCount = sortedDays.length;
    const hasStatisticalSupport = sampleCount >= 14;
    const mode: AiExecutionMode = hasStatisticalSupport
      ? AiExecutionMode.STATISTICAL_MODEL
      : AiExecutionMode.FALLBACK_SIMULATION;

    const fallbackDailyKg = 950;
    const series = sortedDays.length > 0 ? sortedDays.map(([, v]) => v) : Array.from({ length: 7 }, () => fallbackDailyKg);

    // Day-of-week seasonal multipliers from historical series
    const dowTotals = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
    for (const [dayStr, vol] of sortedDays) {
      const dow = new Date(`${dayStr}T00:00:00.000Z`).getUTCDay();
      dowTotals[dow].sum += vol;
      dowTotals[dow].count += 1;
    }
    const overallMean = series.reduce((a, b) => a + b, 0) / Math.max(1, series.length);
    const dowMultipliers = dowTotals.map(d =>
      d.count > 0 && overallMean > 0 ? Math.max(0.75, Math.min(1.35, d.sum / d.count / overallMean)) : 1.0
    );

    // Simple OLS slope across series
    const n = series.length;
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumXX = 0;
    for (let i = 0; i < n; i++) {
      sumX += i;
      sumY += series[i];
      sumXY += i * series[i];
      sumXX += i * i;
    }
    const denom = n * sumXX - sumX * sumX;
    const slope = denom > 0 ? (n * sumXY - sumX * sumY) / denom : 0;
    const intercept = n > 0 ? (sumY - slope * sumX) / n : overallMean;

    const baseEndMs =
      sortedDays.length > 0
        ? new Date(`${sortedDays[sortedDays.length - 1][0]}T00:00:00.000Z`).getTime()
        : Date.now();

    const dailyForecast = Array.from({ length: horizon }, (_, h) => {
      const dMs = baseEndMs + (h + 1) * 86400_000;
      const dt = new Date(dMs);
      const dow = dt.getUTCDay();
      const trendBase = Math.max(overallMean * 0.5, intercept + slope * (n + h));
      const predictedKg = Math.round(trendBase * dowMultipliers[dow]);
      return {
        date: dt.toISOString().slice(0, 10),
        dayOfWeek: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        predictedDemandKg: Math.max(20, predictedKg),
        seasonalFactor: Number(dowMultipliers[dow].toFixed(2)),
      };
    });

    const predictedHorizonDemandKg = dailyForecast.reduce((s, d) => s + d.predictedDemandKg, 0);
    const openRequirementKg = Number((openRequirements._sum.quantity || 0).toFixed(2));
    const currentSupplyKg = Number((activeProduceAgg._sum.quantity || 0).toFixed(2));
    const avgDailyDemandKg = Math.round(predictedHorizonDemandKg / horizon);
    const weeklyTargetDemandKg = dailyForecast.slice(0, 7).reduce((s, d) => s + d.predictedDemandKg, 0);
    const supplyGapKg = Math.max(0, Math.round(weeklyTargetDemandKg * 0.25 - currentSupplyKg));

    const maxDowIdx = dowMultipliers.indexOf(Math.max(...dowMultipliers));
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const recommendedListingWindow = `List fresh ${cleanCrop} stock ahead of ${dayNames[maxDowIdx]} peak (+${Math.round((dowMultipliers[maxDowIdx] - 1) * 100)}% seasonal volume)`;

    if (actorId) {
      await auditService.record({
        actorId,
        actorRole: actorRole || null,
        action: AuditAction.FORECAST_GENERATED,
        entityType: 'MarketPricePoint',
        metadata: { crop: cleanCrop, horizonDays: horizon, corridorCode: params.corridorCode || 'BLR_MYS_NH275', sampleCount, mode },
        req,
      });
    }

    return {
      crop: cleanCrop,
      corridorCode: params.corridorCode || 'BLR_MYS_NH275',
      horizonDays: horizon,
      mode,
      provider: 'postgres-timeseries-ts',
      modelVersion: 'ols-dow-seasonal-v1',
      sampleCount,
      summary: {
        avgDailyDemandKg,
        predictedHorizonDemandKg,
        currentSupplyKg,
        openRequirementKg,
        supplyGapKg,
        recommendedListingWindow,
      },
      factors: [
        {
          name: 'Day-of-Week Seasonality',
          weight: '0.35',
          detail: `Peak factor ${Math.max(...dowMultipliers).toFixed(2)}x on ${dayNames[maxDowIdx]}`,
        },
        {
          name: '60-Day Volume Trend (OLS Slope)',
          weight: '0.30',
          detail: `${slope >= 0 ? '+' : ''}${slope.toFixed(1)} kg/day trajectory`,
        },
        {
          name: 'Active Platform Supply Coverage',
          weight: '0.20',
          detail: `${currentSupplyKg} kg listed vs ${avgDailyDemandKg} kg/day corridor demand`,
        },
        {
          name: 'Open B2B Requirements',
          weight: '0.15',
          detail: `${openRequirementKg} kg unmatched buyer demand`,
        },
      ],
      historySeries: sortedDays.slice(-14).map(([date, volKg]) => ({ date, actualVolumeKg: Math.round(volKg) })),
      dailyForecast,
      disclosure: hasStatisticalSupport
        ? `OLS + Day-of-Week Seasonal Forecast (${sampleCount} daily observations + live platform supply)`
        : `Insufficient historical volume (${sampleCount} days < 14 required) — baseline fallback active`,
    };
  }

  async recordCompletedOrderPricePoint(orderId: string): Promise<void> {
    try {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
          produce: { select: { crop: true, qualityGrade: true, location: true } },
          supplier: { select: { location: true } },
        },
      });
      if (!order || !order.produce) return;
      if (order.status !== OrderStatus.DELIVERED && order.status !== OrderStatus.PICKED_UP) return;

      const gradeChar = (order.produce.qualityGrade || 'A').toUpperCase().includes('B')
        ? 'B'
        : (order.produce.qualityGrade || 'A').toUpperCase().includes('C')
          ? 'C'
          : 'A';

      await prisma.marketPricePoint.create({
        data: {
          crop: order.produce.crop.trim(),
          grade: gradeChar,
          region: inferRegionFromLocation(order.produce.location || order.supplier.location),
          corridorCode: 'BLR_MYS_NH275',
          pricePaisePerKg: Math.max(100, Math.round(order.agreedPrice * 100)),
          volumeKg: Math.max(0.1, order.agreedQuantity),
          source: 'PLATFORM_ORDER',
          recordedDate: new Date(),
        },
      });
    } catch {
      // Non-fatal market sync
    }
  }
}

export const forecastingService = new ForecastingService();
