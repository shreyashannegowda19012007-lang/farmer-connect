import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';
import {
  computeRouteDetourFromCoords,
  encodeSimplePolyline,
  MockCorridorDirectionsProvider,
} from './mockCorridorDirectionsProvider';

export const OSRM_COST_PER_REQ_PAISE = 0; // Compute-only self-hosted OSRM (near-zero marginal request cost)

export class OsrmDirectionsProvider implements DirectionsProvider {
  readonly mode = 'osrm' as const;
  readonly costPerUncachedCallPaise = OSRM_COST_PER_REQ_PAISE;
  private readonly fallback = new MockCorridorDirectionsProvider();

  async getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
    const baseUrl = (ENV.OSRM_BASE_URL || process.env.OSRM_BASE_URL || '').trim().replace(/\/$/, '');
    if (!baseUrl) {
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'osrm', isSimulation: true };
    }

    const url =
      `${baseUrl}/route/v1/driving/` +
      `${origin.lng},${origin.lat};${destination.lng},${destination.lat}` +
      `?overview=full&geometries=geojson`;

    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) throw new Error(`HTTP_${resp.status}`);
      const json = (await resp.json()) as any;
      const route = json?.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (!route || !Array.isArray(coords) || coords.length < 2) {
        throw new Error('NO_ROUTE_RETURNED');
      }
      return {
        coordinates: coords.map((c: [number, number]) => [Number(c[0]), Number(c[1])]),
        encodedPolyline: encodeSimplePolyline(coords),
        distanceMeters: Math.round(Number(route.distance || 0)),
        durationSeconds: Math.round(Number(route.duration || 0)),
        provider: 'osrm',
        cacheHit: false,
        isSimulation: false,
      };
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Self-hosted OSRM unavailable; failing over to deterministic simulation');
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'osrm', isSimulation: true };
    }
  }

  async estimateDetour(
    routeCoords: [number, number][],
    routeDurationSeconds: number,
    pickupPoint: LatLng
  ): Promise<DetourEstimate> {
    return {
      ...computeRouteDetourFromCoords(routeCoords, routeDurationSeconds, pickupPoint),
      cacheHit: false,
    };
  }
}
