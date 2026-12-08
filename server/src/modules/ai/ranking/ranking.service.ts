import { prisma } from '../../../infra/prisma';
import { getRedisClient } from '../../../infra/redis';

const BENCHMARK_CACHE_KEY = 'cache:crop-benchmarks:30d';
const BENCHMARK_CACHE_TTL_SEC = 120;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * rKm * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type RankingSortOption = 'recommended' | 'detour' | 'price_asc' | 'rating' | 'freshness';

export interface ScoreBreakdown {
  distanceDetourScore: number;
  freshnessScore: number;
  trustRatingScore: number;
  priceFitScore: number;
}

export interface RankedScoreResult {
  rankingScore: number;
  scoreBreakdown: ScoreBreakdown;
  explanationTags: string[];
}

export class RankingService {
  /**
   * Batch loads latest benchmark median INR/kg per crop to eliminate N+1 DB lookups.
   */
  async getCropBenchmarkMap(crops: string[]): Promise<Map<string, number>> {
    const clean = Array.from(new Set(crops.map(c => c.trim().toLowerCase()).filter(Boolean)));
    const map = new Map<string, number>();
    if (clean.length === 0) return map;

    const redis = getRedisClient();
    let cachedAll: Record<string, number> | null = null;
    try {
      const raw = await redis.get(BENCHMARK_CACHE_KEY);
      if (raw) {
        cachedAll = JSON.parse(raw) as Record<string, number>;
      }
    } catch {
      cachedAll = null;
    }

    if (!cachedAll) {
      const since = new Date(Date.now() - 30 * 86400_000);
      const points = await prisma.marketPricePoint.findMany({
        where: { recordedDate: { gte: since } },
        orderBy: { recordedDate: 'desc' },
        select: { crop: true, pricePaisePerKg: true },
        take: 1500,
      });

      const buckets = new Map<string, number[]>();
      for (const pt of points) {
        const k = pt.crop.trim().toLowerCase();
        const arr = buckets.get(k) || [];
        arr.push(pt.pricePaisePerKg);
        buckets.set(k, arr);
      }

      cachedAll = {};
      for (const [k, vals] of buckets.entries()) {
        const sorted = [...vals].sort((a, b) => a - b);
        const mid = sorted[Math.floor(sorted.length / 2)];
        cachedAll[k] = mid / 100;
      }

      try {
        await redis.set(BENCHMARK_CACHE_KEY, JSON.stringify(cachedAll), 'EX', BENCHMARK_CACHE_TTL_SEC);
      } catch {
        // Non-fatal cache write failure
      }
    }

    for (const k of clean) {
      if (typeof cachedAll[k] === 'number') {
        map.set(k, cachedAll[k]);
      }
    }
    return map;
  }

  scoreCandidate(input: {
    distanceKm?: number | null;
    detourMinutes?: number | null;
    fromLat?: number | null;
    fromLng?: number | null;
    toLat?: number | null;
    toLng?: number | null;
    locationA?: string | null;
    locationB?: string | null;
    harvestDate?: Date | string | null;
    availableUntil?: Date | string | null;
    averageRating?: number | null;
    ratingCount?: number | null;
    supplierVerified?: boolean;
    expectedPrice: number;
    benchmarkRupees?: number | null;
    availableQuantity: number;
    requestedQuantity?: number | null;
  }): RankedScoreResult {
    // 1. Distance / Detour Score (0..30)
    let distanceDetourScore = 18;
    let computedDistanceKm = input.distanceKm ?? null;
    if (
      computedDistanceKm === null &&
      typeof input.fromLat === 'number' &&
      typeof input.fromLng === 'number' &&
      typeof input.toLat === 'number' &&
      typeof input.toLng === 'number'
    ) {
      computedDistanceKm = haversineKm(input.fromLat, input.fromLng, input.toLat, input.toLng);
    }

    if (typeof input.detourMinutes === 'number' && typeof computedDistanceKm === 'number') {
      const detourPart = Math.max(0, 1 - input.detourMinutes / 45) * 15;
      const distPart = Math.max(0, 1 - computedDistanceKm / 25) * 15;
      distanceDetourScore = detourPart + distPart;
    } else if (typeof computedDistanceKm === 'number') {
      distanceDetourScore = Math.max(4, Math.min(30, (1 - computedDistanceKm / 120) * 30));
    } else if (input.locationA && input.locationB) {
      const a = input.locationA.trim().toLowerCase();
      const b = input.locationB.trim().toLowerCase();
      distanceDetourScore = a && b && (a.includes(b) || b.includes(a)) ? 26 : 15;
    }

    // 2. Freshness Score (0..25)
    let freshnessScore = 16;
    if (input.harvestDate) {
      const hMs = new Date(input.harvestDate).getTime();
      if (Number.isFinite(hMs)) {
        const ageDays = Math.abs(Date.now() - hMs) / 86400_000;
        if (ageDays <= 1.5) freshnessScore = 25;
        else if (ageDays <= 3.5) freshnessScore = 22;
        else if (ageDays <= 7) freshnessScore = 18;
        else if (ageDays <= 14) freshnessScore = 13;
        else freshnessScore = 7;
      }
    }
    if (input.availableUntil) {
      const expMs = new Date(input.availableUntil).getTime();
      if (Number.isFinite(expMs) && expMs < Date.now()) {
        freshnessScore = Math.max(2, freshnessScore - 10);
      }
    }

    // 3. Bayesian Rating & Trust Score (0..25)
    const count = Math.max(0, Number(input.ratingCount || 0));
    const avg = Math.max(0, Math.min(5, Number(input.averageRating || 0)));
    const bayesian = (count * avg + 5 * 4.1) / (count + 5);
    const ratingPart = (bayesian / 5) * 17;
    const verificationBonus = input.supplierVerified ? 8 : 0;
    const trustRatingScore = Math.min(25, ratingPart + verificationBonus);

    // 4. Price Competitiveness & Quantity Fit (0..20)
    const benchmark = input.benchmarkRupees && input.benchmarkRupees > 0 ? input.benchmarkRupees : input.expectedPrice;
    const ratio = benchmark > 0 ? input.expectedPrice / benchmark : 1;
    let pricePart = 10;
    if (ratio <= 0.85) pricePart = 15;
    else if (ratio <= 1.0) pricePart = 13;
    else if (ratio <= 1.15) pricePart = 10;
    else if (ratio <= 1.3) pricePart = 6;
    else pricePart = 3;

    const reqQty = input.requestedQuantity ?? 5;
    const qtyCoverage = reqQty > 0 ? Math.min(1, input.availableQuantity / reqQty) : 1;
    const priceFitScore = pricePart + qtyCoverage * 5;

    const total = Number(
      Math.max(
        0,
        Math.min(100, distanceDetourScore + freshnessScore + trustRatingScore + priceFitScore)
      ).toFixed(1)
    );

    const explanationTags: string[] = [];
    if (input.supplierVerified) explanationTags.push('Verified KYC');
    if (bayesian >= 4.4 && count > 0) explanationTags.push(`Top Rated (${avg.toFixed(1)}★ · ${count})`);
    if (freshnessScore >= 22) explanationTags.push('Fresh Harvest');
    if (ratio <= 1.0) explanationTags.push('Competitive Price');
    if (typeof input.detourMinutes === 'number' && input.detourMinutes <= 10) {
      explanationTags.push(`Low Detour (${input.detourMinutes}m)`);
    }

    return {
      rankingScore: total,
      scoreBreakdown: {
        distanceDetourScore: Number(distanceDetourScore.toFixed(1)),
        freshnessScore: Number(freshnessScore.toFixed(1)),
        trustRatingScore: Number(trustRatingScore.toFixed(1)),
        priceFitScore: Number(priceFitScore.toFixed(1)),
      },
      explanationTags,
    };
  }
}

export const rankingService = new RankingService();
