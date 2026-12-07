import { DetourEstimate, DirectionsProvider, DirectionsRoute, LatLng } from './directions.interface';

export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function approxPointToSegmentMeters(p: LatLng, a: LatLng, b: LatLng): { distMeters: number; t: number } {
  const cosLat = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const kx = 111320 * cosLat;
  const ky = 110540;
  const ax = a.lng * kx;
  const ay = a.lat * ky;
  const bx = b.lng * kx;
  const by = b.lat * ky;
  const px = p.lng * kx;
  const py = p.lat * ky;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return {
    distMeters: Math.hypot(px - projX, py - projY),
    t,
  };
}

export function encodeSimplePolyline(coords: [number, number][]): string {
  return `fc:${coords.map(([lng, lat]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(';')}`;
}

export function computeRouteDetourFromCoords(
  routeCoords: [number, number][],
  routeDurationSeconds: number,
  pickupPoint: LatLng
): DetourEstimate {
  if (routeCoords.length < 2) {
    return {
      detourDistanceMeters: 0,
      detourDurationSeconds: 0,
      detourMinutes: 0,
      pickupEtaMinutesFromStart: 0,
    };
  }

  let totalRouteLen = 0;
  const cumLengths: number[] = [0];
  for (let i = 1; i < routeCoords.length; i++) {
    const segLen = haversineDistanceMeters(
      { lng: routeCoords[i - 1][0], lat: routeCoords[i - 1][1] },
      { lng: routeCoords[i][0], lat: routeCoords[i][1] }
    );
    totalRouteLen += segLen;
    cumLengths.push(totalRouteLen);
  }

  let minPerpDist = Infinity;
  let bestCumDist = 0;
  for (let i = 1; i < routeCoords.length; i++) {
    const a: LatLng = { lng: routeCoords[i - 1][0], lat: routeCoords[i - 1][1] };
    const b: LatLng = { lng: routeCoords[i][0], lat: routeCoords[i][1] };
    const res = approxPointToSegmentMeters(pickupPoint, a, b);
    if (res.distMeters < minPerpDist) {
      minPerpDist = res.distMeters;
      const segLen = cumLengths[i] - cumLengths[i - 1];
      bestCumDist = cumLengths[i - 1] + res.t * segLen;
    }
  }

  // Round-trip exit + return road winding multiplier (~2 * 1.25)
  const detourDistanceMeters = Math.round(minPerpDist * 2.5);
  // Average approach speed ~38 km/h (~10.55 m/s) + 2 min stop overhead if off-highway
  const travelSeconds = detourDistanceMeters > 100 ? Math.round(detourDistanceMeters / 10.55) + 120 : 120;
  const detourMinutes = Math.round((travelSeconds / 60) * 10) / 10;
  const fraction = totalRouteLen > 0 ? bestCumDist / totalRouteLen : 0;
  const pickupEtaMinutesFromStart = Math.round((fraction * routeDurationSeconds) / 60);

  return {
    detourDistanceMeters,
    detourDurationSeconds: travelSeconds,
    detourMinutes,
    pickupEtaMinutesFromStart,
  };
}

// Known Karnataka corridor anchor waypoints for realistic local/CI highway routing
const NH275_WAYPOINTS: LatLng[] = [
  { lat: 12.9716, lng: 77.5946 }, // Bengaluru
  { lat: 12.7966, lng: 77.4024 }, // Bidadi
  { lat: 12.7150, lng: 77.2810 }, // Ramanagara
  { lat: 12.6518, lng: 77.2066 }, // Channapatna
  { lat: 12.5842, lng: 77.0449 }, // Maddur
  { lat: 12.5218, lng: 76.8951 }, // Mandya
  { lat: 12.4237, lng: 76.6829 }, // Srirangapatna
  { lat: 12.2958, lng: 76.6394 }, // Mysuru
];

const NH48_WAYPOINTS: LatLng[] = [
  { lat: 12.9716, lng: 77.5946 }, // Bengaluru
  { lat: 13.0992, lng: 77.3910 }, // Nelamangala
  { lat: 13.2190, lng: 77.2350 }, // Dobbaspet
  { lat: 13.3379, lng: 77.1173 }, // Tumakuru
];

export class MockCorridorDirectionsProvider implements DirectionsProvider {
  readonly mode = 'mock' as const;
  readonly costPerUncachedCallPaise = 0;

  async getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute> {
    let points: LatLng[] = [];

    const nearBlr = haversineDistanceMeters(origin, NH275_WAYPOINTS[0]) < 25_000;
    const nearMys = haversineDistanceMeters(destination, NH275_WAYPOINTS[NH275_WAYPOINTS.length - 1]) < 25_000;
    const nearBlrRev = haversineDistanceMeters(destination, NH275_WAYPOINTS[0]) < 25_000;
    const nearMysRev = haversineDistanceMeters(origin, NH275_WAYPOINTS[NH275_WAYPOINTS.length - 1]) < 25_000;
    const nearTum = haversineDistanceMeters(destination, NH48_WAYPOINTS[NH48_WAYPOINTS.length - 1]) < 25_000;

    if (nearBlr && nearMys) {
      points = [origin, ...NH275_WAYPOINTS.slice(1, -1), destination];
    } else if (nearMysRev && nearBlrRev) {
      points = [origin, ...[...NH275_WAYPOINTS].reverse().slice(1, -1), destination];
    } else if (nearBlr && nearTum) {
      points = [origin, ...NH48_WAYPOINTS.slice(1, -1), destination];
    } else {
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        points.push({
          lat: origin.lat + (destination.lat - origin.lat) * t,
          lng: origin.lng + (destination.lng - origin.lng) * t,
        });
      }
    }

    const coordinates: [number, number][] = points.map(p => [p.lng, p.lat]);
    let rawDist = 0;
    for (let i = 1; i < points.length; i++) {
      rawDist += haversineDistanceMeters(points[i - 1], points[i]);
    }
    const distanceMeters = Math.max(500, Math.round(rawDist * 1.14));
    // Average highway corridor speed ~56 km/h (~15.55 m/s)
    const durationSeconds = Math.max(60, Math.round(distanceMeters / 15.55));

    return {
      coordinates,
      encodedPolyline: encodeSimplePolyline(coordinates),
      distanceMeters,
      durationSeconds,
      provider: 'mock',
      cacheHit: false,
      isSimulation: true,
    };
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
