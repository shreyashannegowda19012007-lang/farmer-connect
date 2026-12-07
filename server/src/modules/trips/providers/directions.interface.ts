export interface LatLng {
  lat: number;
  lng: number;
}

export interface DirectionsRoute {
  coordinates: [number, number][]; // [lng, lat][]
  encodedPolyline: string;
  distanceMeters: number;
  durationSeconds: number;
  provider: 'mock' | 'google';
  cacheHit?: boolean;
  isSimulation: boolean;
}

export interface DetourEstimate {
  detourDistanceMeters: number;
  detourDurationSeconds: number;
  detourMinutes: number;
  pickupEtaMinutesFromStart: number;
  cacheHit?: boolean;
}

export interface DirectionsProvider {
  readonly mode: 'mock' | 'google';
  getRoute(origin: LatLng, destination: LatLng): Promise<DirectionsRoute>;
  estimateDetour(
    routeCoords: [number, number][],
    routeDurationSeconds: number,
    pickupPoint: LatLng
  ): Promise<DetourEstimate>;
}
