import crypto from 'crypto';
import { MapsProviderType } from '@prisma/client';
import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import { prisma, prismaRead } from '../../../infra/prisma';
import { ensureRedisConnected, getJson, getRedisClient, setJson } from '../../../infra/redis';
import {
  DetourEstimate,
  DirectionsProvider,
  DirectionsProviderMode,
  DirectionsRoute,
  LatLng,
} from './directions.interface';
import { GoogleMapsDirectionsProvider } from './googleMapsDirectionsProvider';
import { MapboxDirectionsProvider } from './mapboxDirectionsProvider';
import { MockCorridorDirectionsProvider } from './mockCorridorDirectionsProvider';
import { OlaMapsDirectionsProvider } from './olaMapsDirectionsProvider';
import { OsrmDirectionsProvider } from './osrmDirectionsProvider';

export const ACTIVE_MAPS_PROVIDER_CACHE_KEY = 'maps:active_provider';

function round4(n: number): string {
  return n.toFixed(4);
}

export function toMapsProviderEnum(mode: string): MapsProviderType {
  const normalized = mode.trim().toUpperCase();
  if (normalized === 'GOOGLE') return MapsProviderType.GOOGLE;
  if (normalized === 'MAPBOX') return MapsProviderType.MAPBOX;
  if (normalized === 'OLA_MAPS' || normalized === 'OLAMAPS') return MapsProviderType.OLA_MAPS;
  if (normalized === 'OSRM') return MapsProviderType.OSRM;
  return MapsProviderType.MOCK;
}

export function toDirectionsMode(provider: MapsProviderType | string): DirectionsProviderMode {
  const normalized = String(provider).trim().toLowerCase();
  if (normalized === 'google') return 'google';
  if (normalized === 'mapbox') return 'mapbox';
  if (normalized === 'ola_maps' || normalized === 'olamaps') return 'ola_maps';
  if (normalized === 'osrm') return 'osrm';
  return 'mock';
}

export function instantiateDirectionsProvider(mode: DirectionsProviderMode): DirectionsProvider {
  switch (mode) {
    case 'google':
      return new GoogleMapsDirectionsProvider();
    case 'mapbox':
      return new MapboxDirectionsProvider();
    case 'ola_maps':
      return new OlaMapsDirectionsProvider();
    case 'osrm':
      return new OsrmDirectionsProvider();
    case 'mock':
    default:
      return new MockCorridorDirectionsProvider();
  }
}

export function getDirectionsProvider(): DirectionsProvider {
  const mode = toDirectionsMode(ENV.MAPS_PROVIDER || process.env.MAPS_PROVIDER || 'mock');
  return instantiateDirectionsProvider(mode);
}

export async function invalidateMapsProviderCache(corridorCode?: string) {
  try {
    if (await ensureRedisConnected()) {
      const keys = [ACTIVE_MAPS_PROVIDER_CACHE_KEY];
      if (corridorCode) keys.push(`maps:corridor_provider:${corridorCode.trim().toUpperCase()}`);
      await getRedisClient().del(...keys);
    }
  } catch {
    // Non-fatal cache invalidation
  }
}

export async function getActiveDirectionsProvider(corridorCode?: string): Promise<DirectionsProvider> {
  // Explicit env override in non-mock test scenarios takes priority if flag is not set
  const envMode = (process.env.MAPS_PROVIDER || ENV.MAPS_PROVIDER || '').trim().toLowerCase();

  try {
    if (corridorCode) {
      const cleanCorridor = corridorCode.trim().toUpperCase();
      const corridorCacheKey = `maps:corridor_provider:${cleanCorridor}`;
      const cachedCorridorMode = await getJson<{ provider: string }>(corridorCacheKey);
      if (cachedCorridorMode?.provider) {
        return instantiateDirectionsProvider(toDirectionsMode(cachedCorridorMode.provider));
      }
      const corridorRow = await prismaRead.pilotCorridor.findUnique({
        where: { code: cleanCorridor },
        select: { defaultMapsProvider: true },
      });
      if (corridorRow?.defaultMapsProvider && corridorRow.defaultMapsProvider !== MapsProviderType.MOCK) {
        await setJson(corridorCacheKey, { provider: corridorRow.defaultMapsProvider }, 60);
        return instantiateDirectionsProvider(toDirectionsMode(corridorRow.defaultMapsProvider));
      }
    }

    const cachedGlobal = await getJson<{ provider: string }>(ACTIVE_MAPS_PROVIDER_CACHE_KEY);
    if (cachedGlobal?.provider) {
      return instantiateDirectionsProvider(toDirectionsMode(cachedGlobal.provider));
    }

    const flag = await prismaRead.featureFlag.findUnique({
      where: { key: 'active_maps_provider' },
      select: { enabled: true, metadata: true },
    });
    const metaProvider = (flag?.metadata as { provider?: string } | null)?.provider;
    if (flag?.enabled && metaProvider) {
      await setJson(ACTIVE_MAPS_PROVIDER_CACHE_KEY, { provider: metaProvider }, 60);
      return instantiateDirectionsProvider(toDirectionsMode(metaProvider));
    }
  } catch {
    // Fail open to env-configured provider
  }

  return instantiateDirectionsProvider(toDirectionsMode(envMode || 'mock'));
}

async function logMapsUsage(params: {
  provider: DirectionsProviderMode;
  operation: 'ROUTE' | 'DETOUR' | 'GEOCODE';
  corridorCode?: string;
  cacheHit: boolean;
  latencyMs: number;
  estimatedCostPaise: number;
}) {
  try {
    await prisma.mapsUsageLog.create({
      data: {
        provider: toMapsProviderEnum(params.provider),
        operation: params.operation,
        corridorCode: params.corridorCode ? params.corridorCode.trim().toUpperCase() : null,
        cacheHit: params.cacheHit,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        estimatedCostPaise: params.cacheHit ? 0 : Math.max(0, params.estimatedCostPaise),
      },
    });
  } catch (err: any) {
    logger.debug({ err: err?.message }, 'Non-fatal MapsUsageLog persistence skip');
  }
}

export async function getCachedCorridorRoute(
  origin: LatLng,
  destination: LatLng,
  corridorCode?: string
): Promise<DirectionsRoute> {
  const startedAt = Date.now();
  const provider = await getActiveDirectionsProvider(corridorCode);
  const cacheKey = `route:${provider.mode}:${round4(origin.lat)},${round4(origin.lng)}:${round4(destination.lat)},${round4(destination.lng)}`;
  const cached = await getJson<DirectionsRoute>(cacheKey);
  if (cached && Array.isArray(cached.coordinates) && cached.coordinates.length >= 2) {
    await logMapsUsage({
      provider: provider.mode,
      operation: 'ROUTE',
      corridorCode,
      cacheHit: true,
      latencyMs: Date.now() - startedAt,
      estimatedCostPaise: 0,
    });
    return { ...cached, cacheHit: true };
  }

  const fresh = await provider.getRoute(origin, destination);
  const ttl = Number.isFinite(ENV.ROUTE_CACHE_TTL_SECONDS) && ENV.ROUTE_CACHE_TTL_SECONDS > 0 ? ENV.ROUTE_CACHE_TTL_SECONDS : 3600;
  await setJson(cacheKey, fresh, ttl);
  await logMapsUsage({
    provider: provider.mode,
    operation: 'ROUTE',
    corridorCode,
    cacheHit: false,
    latencyMs: Date.now() - startedAt,
    estimatedCostPaise: provider.costPerUncachedCallPaise,
  });
  return { ...fresh, cacheHit: false };
}

export async function getCachedDetourEstimate(
  routeKeySalt: string,
  routeCoords: [number, number][],
  routeDurationSeconds: number,
  pickupPoint: LatLng,
  corridorCode?: string
): Promise<DetourEstimate> {
  const startedAt = Date.now();
  const provider = await getActiveDirectionsProvider(corridorCode);
  const routeHash = crypto.createHash('sha1').update(routeKeySalt).digest('hex').slice(0, 12);
  const cacheKey = `detour:${provider.mode}:${routeHash}:${round4(pickupPoint.lat)},${round4(pickupPoint.lng)}`;
  const cached = await getJson<DetourEstimate>(cacheKey);
  if (cached && typeof cached.detourDurationSeconds === 'number') {
    await logMapsUsage({
      provider: provider.mode,
      operation: 'DETOUR',
      corridorCode,
      cacheHit: true,
      latencyMs: Date.now() - startedAt,
      estimatedCostPaise: 0,
    });
    return { ...cached, cacheHit: true };
  }

  const fresh = await provider.estimateDetour(routeCoords, routeDurationSeconds, pickupPoint);
  const ttl = Number.isFinite(ENV.ROUTE_CACHE_TTL_SECONDS) && ENV.ROUTE_CACHE_TTL_SECONDS > 0 ? ENV.ROUTE_CACHE_TTL_SECONDS : 3600;
  await setJson(cacheKey, fresh, ttl);
  await logMapsUsage({
    provider: provider.mode,
    operation: 'DETOUR',
    corridorCode,
    cacheHit: false,
    latencyMs: Date.now() - startedAt,
    estimatedCostPaise: provider.mode === 'google' ? 20 : provider.mode === 'mapbox' ? 2 : provider.mode === 'ola_maps' ? 1 : 0,
  });
  return { ...fresh, cacheHit: false };
}
