import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';
import {
  computeRouteDetourFromCoords,
  encodeSimplePolyline,
  MockCorridorDirectionsProvider,
} from './mockCorridorDirectionsProvider';

export const MAPBOX_COST_PER_REQ_PAISE = 4; // ~Rs 0.04 per uncached route request

export class MapboxDirectionsProvider implements DirectionsProvider {
  readonly mode = 'mapbox' as const;
  readonly costPerUncachedCallPaise = MAPBOX_COST_PER_REQ_PAISE;
  private readonly fallback = new MockCorridorDirectionsProvider();

  async getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
    const token = ENV.MAPBOX_ACCESS_TOKEN || process.env.MAPBOX_ACCESS_TOKEN;
    if (!token) {
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'mapbox', isSimulation: true };
    }

    const url =
      `https://api.mapbox.com/directions/v5/mapbox/driving/` +
      `${origin.lng},${origin.lat};${destination.lng},${destination.lat}` +
      `?geometries=geojson&overview=full&access_token=${encodeURIComponent(token)}`;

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
        provider: 'mapbox',
        cacheHit: false,
        isSimulation: false,
      };
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Mapbox Directions API unavailable; failing over to deterministic simulation');
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'mapbox', isSimulation: true };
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
