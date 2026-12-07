import { Request } from 'express';
import { AuditAction, MapsProviderType, Role } from '@prisma/client';
import { ENV } from '../../config/env';
import { getDbRoutingStatus, prisma, prismaRead } from '../../infra/prisma';
import { getModuleLatencyStats } from '../../infra/middleware/latencyTracker';
import { getQueueDepths } from '../../infra/queues';
import { getRedisRuntimeStats } from '../../infra/redis';
import { auditService } from '../audit/audit.service';
import {
  ACTIVE_MAPS_PROVIDER_CACHE_KEY,
  getActiveDirectionsProvider,
  invalidateMapsProviderCache,
} from '../trips/providers/directionsFactory';

const GOOGLE_BASELINE_COST_PER_CALL_PAISE = 42;

const PROVIDER_UNIT_COST_PAISE: Record<MapsProviderType, number> = {
  MOCK: 0,
  OSRM: 0,
  OLA_MAPS: 2,
  MAPBOX: 4,
  GOOGLE: 42,
};

export class ScaleService {
  async getMapsTelemetry() {
    const [logs, corridors, activeProvider] = await Promise.all([
      prismaRead.mapsUsageLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      prismaRead.pilotCorridor.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          code: true,
          name: true,
          cityOrigin: true,
          cityDestination: true,
          defaultMapsProvider: true,
        },
      }),
      getActiveDirectionsProvider(),
    ]);

    const byProvider = new Map<
      MapsProviderType,
      {
        provider: MapsProviderType;
        requests: number;
        cacheHits: number;
        cacheMisses: number;
        totalLatencyMs: number;
        totalEstimatedCostPaise: number;
      }
    >();

    for (const p of Object.values(MapsProviderType)) {
      byProvider.set(p, {
        provider: p,
        requests: 0,
        cacheHits: 0,
        cacheMisses: 0,
        totalLatencyMs: 0,
        totalEstimatedCostPaise: 0,
      });
    }

    let totalRequests = 0;
    let totalCacheHits = 0;
    let totalEstimatedCostPaise = 0;

    for (const row of logs) {
      totalRequests += 1;
      if (row.cacheHit) totalCacheHits += 1;
      totalEstimatedCostPaise += row.estimatedCostPaise;

      const entry = byProvider.get(row.provider)!;
      entry.requests += 1;
      if (row.cacheHit) entry.cacheHits += 1;
      else entry.cacheMisses += 1;
      entry.totalLatencyMs += row.latencyMs;
      entry.totalEstimatedCostPaise += row.estimatedCostPaise;
    }

    const totalCacheMisses = totalRequests - totalCacheHits;
    const cacheHitRatePct =
      totalRequests > 0 ? Number(((totalCacheHits * 100) / totalRequests).toFixed(1)) : 0;
    const googleCounterfactualPaise = totalRequests * GOOGLE_BASELINE_COST_PER_CALL_PAISE;
    const projectedSavingsPaise = Math.max(0, googleCounterfactualPaise - totalEstimatedCostPaise);
    const projectedSavingsPct =
      googleCounterfactualPaise > 0
        ? Number(((projectedSavingsPaise * 100) / googleCounterfactualPaise).toFixed(1))
        : 0;

    return {
      activeGlobalProvider: activeProvider.mode.toUpperCase(),
      summary: {
        totalRequests,
        cacheHits: totalCacheHits,
        cacheMisses: totalCacheMisses,
        cacheHitRatePct,
        totalEstimatedCostPaise,
        googleCounterfactualPaise,
        projectedSavingsPaise,
        projectedSavingsPct,
      },
      providerCatalog: [
        {
          provider: MapsProviderType.MOCK,
          label: 'Deterministic Local Simulation',
          costPerUncachedReqPaise: 0,
          requiresKey: false,
          configured: true,
        },
        {
          provider: MapsProviderType.OSRM,
          label: 'Self-Hosted OSRM Engine',
          costPerUncachedReqPaise: 0,
          requiresKey: false,
          configured: Boolean(ENV.OSRM_BASE_URL),
        },
        {
          provider: MapsProviderType.OLA_MAPS,
          label: 'Ola Maps India Routing API',
          costPerUncachedReqPaise: 2,
          requiresKey: true,
          configured: Boolean(ENV.OLA_MAPS_API_KEY),
        },
        {
          provider: MapsProviderType.MAPBOX,
          label: 'Mapbox Directions API',
          costPerUncachedReqPaise: 4,
          requiresKey: true,
          configured: Boolean(ENV.MAPBOX_ACCESS_TOKEN),
        },
        {
          provider: MapsProviderType.GOOGLE,
          label: 'Google Maps Directions API',
          costPerUncachedReqPaise: 42,
          requiresKey: true,
          configured: Boolean(ENV.GOOGLE_MAPS_API_KEY),
        },
      ],
      byProvider: Array.from(byProvider.values()).map(b => ({
        provider: b.provider,
        requests: b.requests,
        cacheHits: b.cacheHits,
        cacheMisses: b.cacheMisses,
        avgLatencyMs: b.requests > 0 ? Math.round(b.totalLatencyMs / b.requests) : 0,
        totalEstimatedCostPaise: b.totalEstimatedCostPaise,
        unitCostPaise: PROVIDER_UNIT_COST_PAISE[b.provider],
      })),
      corridors,
      disclosure:
        activeProvider.mode === 'mock' ||
        (!ENV.GOOGLE_MAPS_API_KEY &&
          !ENV.MAPBOX_ACCESS_TOKEN &&
          !ENV.OLA_MAPS_API_KEY &&
          !ENV.OSRM_BASE_URL)
          ? 'Maps provider runs deterministic corridor geometry fallback when live vendor keys/OSRM URL are unset.'
          : `Active routing mode: ${activeProvider.mode.toUpperCase()}`,
    };
  }

  async switchMapsProvider(
    adminId: string,
    input: { provider: string; corridorCode?: string },
    req?: Request
  ) {
    const cleanProvider = String(input.provider || '')
      .trim()
      .toUpperCase() as MapsProviderType;
    if (!Object.values(MapsProviderType).includes(cleanProvider)) {
      throw new Error('VALIDATION:provider must be MOCK, GOOGLE, MAPBOX, OLA_MAPS, or OSRM');
    }

    let updatedCorridorCode: string | null = null;
    if (input.corridorCode && input.corridorCode.trim() && input.corridorCode.trim().toUpperCase() !== 'GLOBAL') {
      const code = input.corridorCode.trim().toUpperCase();
      const existing = await prisma.pilotCorridor.findUnique({ where: { code } });
      if (!existing) throw new Error('CORRIDOR_NOT_FOUND');
      await prisma.pilotCorridor.update({
        where: { code },
        data: { defaultMapsProvider: cleanProvider },
      });
      updatedCorridorCode = code;
    } else {
      await prisma.featureFlag.upsert({
        where: { key: 'active_maps_provider' },
        update: {
          enabled: true,
          metadata: { provider: cleanProvider },
          updatedById: adminId,
        },
        create: {
          key: 'active_maps_provider',
          enabled: true,
          description: 'Runtime pluggable directions provider selection',
          rolloutPercent: 100,
          metadata: { provider: cleanProvider },
          updatedById: adminId,
        },
      });
    }

    await invalidateMapsProviderCache(updatedCorridorCode || undefined);
    // Ensure Redis stale flag cache does not persist under key
    void ACTIVE_MAPS_PROVIDER_CACHE_KEY;

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.MAPS_PROVIDER_SWITCHED,
      entityType: updatedCorridorCode ? 'PilotCorridor' : 'FeatureFlag',
      entityId: updatedCorridorCode || 'active_maps_provider',
      metadata: {
        provider: cleanProvider,
        corridorCode: updatedCorridorCode || 'GLOBAL',
      },
      req,
    });

    return {
      provider: cleanProvider,
      corridorCode: updatedCorridorCode || 'GLOBAL',
      telemetry: await this.getMapsTelemetry(),
    };
  }

  async getSystemReadiness(adminId?: string, auditBudgetCheck = false, req?: Request) {
    const [dbRouting, redisStats, queueDepths, mapsTelemetry] = await Promise.all([
      Promise.resolve(getDbRoutingStatus()),
      getRedisRuntimeStats(),
      getQueueDepths(),
      this.getMapsTelemetry(),
    ]);

    const moduleLatencies = getModuleLatencyStats();
    const queueMap = new Map(queueDepths.map(q => [q.name, q]));

    const splitAdvisor = moduleLatencies.map(stat => {
      const relatedQueue =
        stat.module === 'payments'
          ? queueMap.get('payouts')
          : stat.module === 'b2b'
            ? queueMap.get('standing-orders')
            : stat.module === 'ai'
              ? queueMap.get('ai-jobs')
              : undefined;
      const pendingDepth = relatedQueue ? relatedQueue.waiting + relatedQueue.active + relatedQueue.delayed : 0;
      const shouldExtract = stat.p95Ms > 250 || pendingDepth > 100;
      return {
        module: stat.module,
        p95Ms: stat.p95Ms,
        sampleCount: stat.sampleCount,
        pendingQueueDepth: pendingDepth,
        recommendation: shouldExtract ? 'RECOMMEND_EXTRACT' : 'MONOLITH_OPTIMAL',
        rationale: shouldExtract
          ? `Module exceeded SLA gate (p95=${stat.p95Ms}ms, queue=${pendingDepth}); extract to dedicated ECS service.`
          : 'Well below p95 > 250ms and queue > 100 extraction thresholds; modular monolith avoids distributed latency.',
      };
    });

    const monthlyBudgetUsd = ENV.MONTHLY_FINOPS_BUDGET_USD || 300;
    const baseInfraUsd = dbRouting.readReplicaConfigured ? 148 : 88;
    const variableMapsUsd = Number(((mapsTelemetry.summary.totalEstimatedCostPaise / 100) / 84).toFixed(2));
    const estimatedMonthlySpendUsd = Number((baseInfraUsd + variableMapsUsd).toFixed(2));
    const budgetUtilizationPct = Number(
      Math.min(100, (estimatedMonthlySpendUsd * 100) / Math.max(1, monthlyBudgetUsd)).toFixed(1)
    );
    const finopsStatus =
      budgetUtilizationPct >= 95 ? 'CRITICAL' : budgetUtilizationPct >= 75 ? 'WARNING' : 'HEALTHY';

    if (auditBudgetCheck && adminId) {
      await auditService.record({
        actorId: adminId,
        actorRole: Role.ADMIN,
        action: AuditAction.FINOPS_BUDGET_CHECKED,
        entityType: 'FinOpsBudget',
        entityId: 'production-budget',
        metadata: {
          monthlyBudgetUsd,
          estimatedMonthlySpendUsd,
          budgetUtilizationPct,
          status: finopsStatus,
        },
        req,
      });
    }

    return {
      architectureMode: 'MODULAR_MONOLITH_READY',
      database: dbRouting,
      redis: redisStats,
      queues: queueDepths,
      moduleLatencies,
      splitAdvisor,
      finops: {
        monthlyBudgetUsd,
        estimatedMonthlySpendUsd,
        budgetUtilizationPct,
        status: finopsStatus,
        costAllocationTags: ['Project=FarmerConnect', 'Environment=production', 'Module=*'],
        recommendations: [
          'Purchase 6-month Compute Savings Plan + RDS Reserved Instance once corridor GMV stays > ₹25L/mo',
          `Prefer OSRM or Ola Maps over Google Maps (current Maps cache hit rate: ${mapsTelemetry.summary.cacheHitRatePct}%)`,
        ],
      },
    };
  }
}

export const scaleService = new ScaleService();
