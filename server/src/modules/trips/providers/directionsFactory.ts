import crypto from 'crypto';
import { ENV } from '../../../config/env';
import { getJson, setJson } from '../../../infra/redis';
import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';
import { GoogleMapsDirectionsProvider } from './googleMapsDirectionsProvider';
import { MockCorridorDirectionsProvider } from './mockCorridorDirectionsProvider';

function round4(n: number): string {
  return n.toFixed(4);
}

export function getDirectionsProvider(): DirectionsProvider {
  const mode = (ENV.MAPS_PROVIDER || process.env.MAPS_PROVIDER || 'mock').toLowerCase();
  if (mode === 'google' && (ENV.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY)) {
    return new GoogleMapsDirectionsProvider();
  }
  return new MockCorridorDirectionsProvider();
}

export async function getCachedCorridorRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
  const provider = getDirectionsProvider();
  const cacheKey = `route:${provider.mode}:${round4(origin.lat)},${round4(origin.lng)}:${round4(destination.lat)},${round4(destination.lng)}`;
  const cached = await getJson<DirectionsRoute>(cacheKey);
  if (cached && Array.isArray(cached.coordinates) && cached.coordinates.length >= 2) {
    return { ...cached, cacheHit: true };
  }

  const fresh = await provider.getRoute(origin, destination);
  const ttl = Number.isFinite(ENV.ROUTE_CACHE_TTL_SECONDS) && ENV.ROUTE_CACHE_TTL_SECONDS > 0 ? ENV.ROUTE_CACHE_TTL_SECONDS : 3600;
  await setJson(cacheKey, fresh, ttl);
  return { ...fresh, cacheHit: false };
}

export async function getCachedDetourEstimate(
  routeKeySalt: string,
  routeCoords: [number, number][],
  routeDurationSeconds: number,
  pickupPoint: LatLng
): Promise<DetourEstimate> {
  const provider = getDirectionsProvider();
  const routeHash = crypto.createHash('sha1').update(routeKeySalt).digest('hex').slice(0, 12);
  const cacheKey = `detour:${provider.mode}:${routeHash}:${round4(pickupPoint.lat)},${round4(pickupPoint.lng)}`;
  const cached = await getJson<DetourEstimate>(cacheKey);
  if (cached && typeof cached.detourDurationSeconds === 'number') {
    return { ...cached, cacheHit: true };
  }

  const fresh = await provider.estimateDetour(routeCoords, routeDurationSeconds, pickupPoint);
  const ttl = Number.isFinite(ENV.ROUTE_CACHE_TTL_SECONDS) && ENV.ROUTE_CACHE_TTL_SECONDS > 0 ? ENV.ROUTE_CACHE_TTL_SECONDS : 3600;
  await setJson(cacheKey, fresh, ttl);
  return { ...fresh, cacheHit: false };
}
