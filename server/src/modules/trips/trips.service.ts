import { Request } from 'express';
import { AuditAction, Prisma, Role, TripStatus, VehicleType } from '@prisma/client';
import { prisma, prismaRead } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { pilotConfigService } from '../pilot/pilotConfig.service';
import { geoService } from '../geo/geo.service';
import { getCachedCorridorRoute } from './providers/directionsFactory';
import { isNonEmptyString, isValidCoordinates } from '../../utils/validation';

const SUPPORTED_LANGUAGES = ['en', 'hi', 'kn'];
const VALID_VEHICLES = Object.values(VehicleType);
const VALID_TRIP_STATUSES = Object.values(TripStatus);

function parsePolylineCoords(raw: string | null | undefined): [number, number][] | null {
  if (!raw || !raw.startsWith('fc:')) return null;
  const parts = raw.slice(3).split(';').filter(Boolean);
  const coords: [number, number][] = [];
  for (const part of parts) {
    const [latStr, lngStr] = part.split(',');
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (isValidCoordinates(lat, lng)) {
      coords.push([lng, lat]);
    }
  }
  return coords.length >= 2 ? coords : null;
}

export class TripsService {
  async getTravellerProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        phoneVerified: true,
        location: true,
        role: true,
        travellerProfile: true,
      },
    });
    if (!user) throw new Error('USER_NOT_FOUND');
    return user;
  }

  async upsertTravellerProfile(
    userId: string,
    input: {
      displayName: string;
      preferredLanguage?: string;
      defaultVehicleType?: string;
      vehicleNumber?: string;
      emergencyContact?: string;
    }
  ) {
    if (!isNonEmptyString(input.displayName)) {
      throw new Error('VALIDATION:displayName is required');
    }
    const lang =
      input.preferredLanguage && SUPPORTED_LANGUAGES.includes(input.preferredLanguage)
        ? input.preferredLanguage
        : 'en';
    const vehicle =
      input.defaultVehicleType && VALID_VEHICLES.includes(input.defaultVehicleType as VehicleType)
        ? (input.defaultVehicleType as VehicleType)
        : VehicleType.SEDAN;

    return await prisma.travellerProfile.upsert({
      where: { userId },
      update: {
        displayName: input.displayName.trim(),
        preferredLanguage: lang,
        defaultVehicleType: vehicle,
        vehicleNumber: input.vehicleNumber?.trim() || null,
        emergencyContact: input.emergencyContact?.trim() || null,
      },
      create: {
        userId,
        displayName: input.displayName.trim(),
        preferredLanguage: lang,
        defaultVehicleType: vehicle,
        vehicleNumber: input.vehicleNumber?.trim() || null,
        emergencyContact: input.emergencyContact?.trim() || null,
      },
    });
  }

  async createTrip(
    travellerId: string,
    actorRole: Role,
    input: {
      originName: string;
      originLat: number;
      originLng: number;
      destinationName: string;
      destinationLat: number;
      destinationLng: number;
      departureTime: Date;
      vehicleType?: VehicleType;
      corridorRadiusKm?: number;
    },
    req?: Request
  ) {
    const corridorRadiusKm = input.corridorRadiusKm ?? 5;
    if (corridorRadiusKm < 1 || corridorRadiusKm > 50) {
      throw new Error('VALIDATION:corridorRadiusKm must be between 1 and 50 km');
    }

    const route = await getCachedCorridorRoute(
      { lat: input.originLat, lng: input.originLng },
      { lat: input.destinationLat, lng: input.destinationLng }
    );

    const estimatedArrivalTime = new Date(input.departureTime.getTime() + route.durationSeconds * 1000);
    const vehicleType = input.vehicleType ?? VehicleType.SEDAN;

    const trip = await prisma.trip.create({
      data: {
        travellerId,
        originName: input.originName.trim(),
        originLat: input.originLat,
        originLng: input.originLng,
        destinationName: input.destinationName.trim(),
        destinationLat: input.destinationLat,
        destinationLng: input.destinationLng,
        departureTime: input.departureTime,
        estimatedArrivalTime,
        vehicleType,
        corridorRadiusKm,
        encodedPolyline: route.encodedPolyline,
        routeDistanceMeters: route.distanceMeters,
        routeDurationSeconds: route.durationSeconds,
        status: TripStatus.PLANNED,
      },
    });

    await this.syncTripRouteGeo(trip.id, route.coordinates);

    await auditService.record({
      actorId: travellerId,
      actorRole,
      action: AuditAction.TRIP_CREATED,
      entityType: 'Trip',
      entityId: trip.id,
      metadata: {
        originName: trip.originName,
        destinationName: trip.destinationName,
        corridorRadiusKm: trip.corridorRadiusKm,
        provider: route.provider,
        cacheHit: Boolean(route.cacheHit),
      },
      req,
    });

    void analyticsService.trackEvent({
      eventName: 'trip_created',
      userId: travellerId,
      role: actorRole,
      entityType: 'Trip',
      entityId: trip.id,
      properties: { corridorRadiusKm: trip.corridorRadiusKm },
      requestId: req?.id ? String(req.id) : null,
    });

    return {
      ...trip,
      routeProvider: route.provider,
      routeCacheHit: Boolean(route.cacheHit),
      isSimulation: route.isSimulation,
    };
  }

  private async syncTripRouteGeo(tripId: string, coordinates: [number, number][]) {
    const valid = coordinates.filter(([lng, lat]) => isValidCoordinates(lat, lng));
    if (valid.length < 2) return;
    const wkt = `LINESTRING(${valid.map(([lng, lat]) => `${lng} ${lat}`).join(', ')})`;
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "Trip"
      SET "routeGeo" = ST_GeomFromText(${wkt}, 4326)::geography
      WHERE "id" = ${tripId}
    `);
  }

  async listMyTrips(travellerId: string, corridorCode?: string) {
    const trips = await prismaRead.trip.findMany({
      where: { travellerId },
      orderBy: [{ departureTime: 'desc' }, { createdAt: 'desc' }],
    });
    if (!corridorCode || corridorCode.trim().toUpperCase() === 'ALL') {
      return trips;
    }
    const corridor = await pilotConfigService.getCorridorByCode(corridorCode);
    if (!corridor) return trips;

    const originNeedle = String(corridor.cityOrigin || '').toLowerCase();
    const destNeedle = String(corridor.cityDestination || '').toLowerCase();
    const toRad = (d: number) => (d * Math.PI) / 180;
    const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    return trips.filter(t => {
      const textMatch =
        (originNeedle &&
          (t.originName.toLowerCase().includes(originNeedle) || t.destinationName.toLowerCase().includes(originNeedle))) &&
        (destNeedle &&
          (t.originName.toLowerCase().includes(destNeedle) || t.destinationName.toLowerCase().includes(destNeedle)));
      if (textMatch) return true;
      const midLat = (t.originLat + t.destinationLat) / 2;
      const midLng = (t.originLng + t.destinationLng) / 2;
      return haversineKm(midLat, midLng, corridor.centerLat, corridor.centerLng) <= Math.max(corridor.corridorRadiusKm * 2, 55);
    });
  }

  async getTripById(tripId: string, actorId: string, actorRole: Role) {
    const trip = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new Error('TRIP_NOT_FOUND');
    if (trip.travellerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }
    return trip;
  }

  async updateTrip(
    tripId: string,
    actorId: string,
    actorRole: Role,
    body: Record<string, unknown>,
    req?: Request
  ) {
    const existing = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!existing) throw new Error('TRIP_NOT_FOUND');
    if (existing.travellerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const nextOriginLat = body.originLat !== undefined ? Number(body.originLat) : existing.originLat;
    const nextOriginLng = body.originLng !== undefined ? Number(body.originLng) : existing.originLng;
    const nextDestLat = body.destinationLat !== undefined ? Number(body.destinationLat) : existing.destinationLat;
    const nextDestLng = body.destinationLng !== undefined ? Number(body.destinationLng) : existing.destinationLng;

    if (!isValidCoordinates(nextOriginLat, nextOriginLng) || !isValidCoordinates(nextDestLat, nextDestLng)) {
      throw new Error('VALIDATION:Invalid origin or destination coordinates');
    }

    let nextRadius = existing.corridorRadiusKm;
    if (body.corridorRadiusKm !== undefined) {
      const r = Number(body.corridorRadiusKm);
      if (!Number.isFinite(r) || r < 1 || r > 50) {
        throw new Error('VALIDATION:corridorRadiusKm must be between 1 and 50 km');
      }
      nextRadius = r;
    }

    let nextDeparture = existing.departureTime;
    if (body.departureTime !== undefined) {
      const dt = new Date(String(body.departureTime));
      if (isNaN(dt.getTime())) throw new Error('VALIDATION:Invalid departureTime');
      nextDeparture = dt;
    }

    let nextVehicle = existing.vehicleType;
    if (body.vehicleType !== undefined) {
      if (!VALID_VEHICLES.includes(body.vehicleType as VehicleType)) {
        throw new Error('VALIDATION:Invalid vehicleType');
      }
      nextVehicle = body.vehicleType as VehicleType;
    }

    let nextStatus = existing.status;
    if (body.status !== undefined) {
      if (!VALID_TRIP_STATUSES.includes(body.status as TripStatus)) {
        throw new Error('VALIDATION:Invalid trip status');
      }
      nextStatus = body.status as TripStatus;
    }

    const endpointsChanged =
      nextOriginLat !== existing.originLat ||
      nextOriginLng !== existing.originLng ||
      nextDestLat !== existing.destinationLat ||
      nextDestLng !== existing.destinationLng;

    let encodedPolyline = existing.encodedPolyline;
    let routeDistanceMeters = existing.routeDistanceMeters;
    let routeDurationSeconds = existing.routeDurationSeconds;
    let routeCoords: [number, number][] | null = null;

    if (endpointsChanged || !encodedPolyline) {
      const route = await getCachedCorridorRoute(
        { lat: nextOriginLat, lng: nextOriginLng },
        { lat: nextDestLat, lng: nextDestLng }
      );
      encodedPolyline = route.encodedPolyline;
      routeDistanceMeters = route.distanceMeters;
      routeDurationSeconds = route.durationSeconds;
      routeCoords = route.coordinates;
    }

    const estimatedArrivalTime = routeDurationSeconds
      ? new Date(nextDeparture.getTime() + routeDurationSeconds * 1000)
      : existing.estimatedArrivalTime;

    const updated = await prisma.trip.update({
      where: { id: tripId },
      data: {
        originName: isNonEmptyString(body.originName) ? body.originName.trim() : existing.originName,
        originLat: nextOriginLat,
        originLng: nextOriginLng,
        destinationName: isNonEmptyString(body.destinationName) ? body.destinationName.trim() : existing.destinationName,
        destinationLat: nextDestLat,
        destinationLng: nextDestLng,
        departureTime: nextDeparture,
        estimatedArrivalTime,
        vehicleType: nextVehicle,
        corridorRadiusKm: nextRadius,
        encodedPolyline,
        routeDistanceMeters,
        routeDurationSeconds,
        status: nextStatus,
      },
    });

    if (routeCoords) {
      await this.syncTripRouteGeo(tripId, routeCoords);
    }

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.TRIP_UPDATED,
      entityType: 'Trip',
      entityId: tripId,
      metadata: { status: updated.status, corridorRadiusKm: updated.corridorRadiusKm },
      req,
    });

    return updated;
  }

  async cancelTrip(tripId: string, actorId: string, actorRole: Role, req?: Request) {
    const existing = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!existing) throw new Error('TRIP_NOT_FOUND');
    if (existing.travellerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const updated = await prisma.trip.update({
      where: { id: tripId },
      data: { status: TripStatus.CANCELLED },
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.TRIP_CANCELLED,
      entityType: 'Trip',
      entityId: tripId,
      req,
    });

    return updated;
  }

  async getTripCorridorProduce(
    tripId: string,
    actorId: string,
    actorRole: Role,
    filters: { crop?: string; verifiedOnly?: boolean; maxDetourMinutes?: number; sortBy?: 'recommended' | 'detour' | 'price_asc' | 'rating' | 'freshness' }
  ) {
    const trip = await prisma.trip.findUnique({ where: { id: tripId } });
    if (!trip) throw new Error('TRIP_NOT_FOUND');
    if (trip.travellerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const route = await getCachedCorridorRoute(
      { lat: trip.originLat, lng: trip.originLng },
      { lat: trip.destinationLat, lng: trip.destinationLng }
    );
    const coords = parsePolylineCoords(trip.encodedPolyline) ?? route.coordinates;
    const salt = `${trip.originLat.toFixed(4)},${trip.originLng.toFixed(4)}->${trip.destinationLat.toFixed(4)},${trip.destinationLng.toFixed(4)}`;

    const result = await geoService.searchRouteCorridorProduce({
      coordinates: coords,
      routeDurationSeconds: trip.routeDurationSeconds ?? route.durationSeconds,
      routeKeySalt: salt,
      corridorRadiusKm: trip.corridorRadiusKm,
      departureTime: trip.departureTime,
      crop: filters.crop,
      verifiedOnly: filters.verifiedOnly,
      maxDetourMinutes: filters.maxDetourMinutes,
      sortBy: filters.sortBy,
    });

    return {
      trip,
      route: {
        distanceMeters: trip.routeDistanceMeters ?? route.distanceMeters,
        durationSeconds: trip.routeDurationSeconds ?? route.durationSeconds,
        coordinates: coords,
        provider: route.provider,
        cacheHit: Boolean(route.cacheHit),
        isSimulation: route.isSimulation,
      },
      detourCacheHits: result.cacheHits,
      produce: result.produce,
    };
  }
}

export const tripsService = new TripsService();
