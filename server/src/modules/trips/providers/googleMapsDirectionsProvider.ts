import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';
import { computeRouteDetourFromCoords, MockCorridorDirectionsProvider } from './mockCorridorDirectionsProvider';

function decodeGooglePolyline(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lng / 1e5, lat / 1e5]);
  }
  return coords;
}

export class GoogleMapsDirectionsProvider implements DirectionsProvider {
  readonly mode = 'google' as const;
  readonly costPerUncachedCallPaise = 42; // ~Rs 0.42 per Google Directions API call
  private readonly fallback = new MockCorridorDirectionsProvider();

  async getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
    const apiKey = ENV.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'google', isSimulation: true };
    }

    const url =
      `https://maps.googleapis.com/maps/api/directions/json` +
      `?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&key=${encodeURIComponent(apiKey)}`;

    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) {
        throw new Error(`HTTP_${resp.status}`);
      }
      const json = (await resp.json()) as any;
      const route = json?.routes?.[0];
      const leg = route?.legs?.[0];
      const polyline: string | undefined = route?.overview_polyline?.points;
      if (!route || !leg || !polyline) {
        throw new Error('NO_ROUTE_RETURNED');
      }

      const coordinates = decodeGooglePolyline(polyline);
      return {
        coordinates,
        encodedPolyline: polyline,
        distanceMeters: Number(leg.distance?.value || 0),
        durationSeconds: Number(leg.duration?.value || 0),
        provider: 'google',
        cacheHit: false,
        isSimulation: false,
      };
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Google Directions API failed; falling back to mock corridor provider');
      const sim = await this.fallback.getRoute(origin, destination);
      return { ...sim, provider: 'google', isSimulation: true };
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
