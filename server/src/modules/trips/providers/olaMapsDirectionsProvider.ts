import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';
import {
  computeRouteDetourFromCoords,
  encodeSimplePolyline,
  MockCorridorDirectionsProvider,
} from './mockCorridorDirectionsProvider';

export const OLA_MAPS_COST_PER_REQ_PAISE = 2; // ~Rs 0.02 per uncached route request

export class OlaMapsDirectionsProvider implements DirectionsProvider {
  readonly mode = 'ola_maps' as const;
  readonly costPerUncachedCallPaise = OLA_MAPS_COST_PER_REQ_PAISE;
  private readonly fallback = new MockCorridorDirectionsProvider();

  async getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
    const apiKey = ENV.OLA_MAPS_API_KEY || process.env.OLA_MAPS_API_KEY;
    if (!apiKey) {
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'ola_maps', isSimulation: true };
    }

    const url =
      `https://api.olamaps.io/routing/v1/directions` +
      `?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&api_key=${encodeURIComponent(apiKey)}`;

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) throw new Error(`HTTP_${resp.status}`);
      const json = (await resp.json()) as any;
      const route = json?.routes?.[0];
      const leg = route?.legs?.[0];
      const rawSteps = Array.isArray(leg?.steps) ? leg.steps : [];
      const coords: [number, number][] = [];
      for (const s of rawSteps) {
        if (s?.start_location?.lng !== undefined && s?.start_location?.lat !== undefined) {
          coords.push([Number(s.start_location.lng), Number(s.start_location.lat)]);
        }
      }
      coords.push([destination.lng, destination.lat]);
      if (!route || !leg || coords.length < 2) {
        throw new Error('NO_ROUTE_RETURNED');
      }
      return {
        coordinates: coords,
        encodedPolyline: encodeSimplePolyline(coords),
        distanceMeters: Math.round(Number(leg.distance || 0)),
        durationSeconds: Math.round(Number(leg.duration || 0)),
        provider: 'ola_maps',
        cacheHit: false,
        isSimulation: false,
      };
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Ola Maps Directions unavailable; failing over to deterministic simulation');
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'ola_maps', isSimulation: true };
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
