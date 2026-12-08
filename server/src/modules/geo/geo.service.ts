import { ListingTier, Prisma, ProduceUnit } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { getCachedCorridorRoute, getCachedDetourEstimate } from '../trips/providers/directionsFactory';
import { rankingService, RankingSortOption, ScoreBreakdown } from '../ai/ranking/ranking.service';
import { isValidCoordinates, normalizeCrop, normalizeGrade } from '../../utils/validation';

export interface CorridorProduceResult extends NearbyProduceRow {
  availableNowQty: number;
  routeFraction: number;
  detourDistanceMeters: number;
  detourDurationSeconds: number;
  detourMinutes: number;
  pickupEtaMinutesFromStart: number;
  estimatedPickupTime: string | null;
  pickupInstructions: string | null;
  supplierRating: number;
  supplierRatingCount: number;
  rankingScore: number;
  scoreBreakdown: ScoreBreakdown;
  explanationTags: string[];
  photos: Array<{ id: string; publicUrl: string; thumbnailUrl: string | null; isPrimary: boolean }>;
  pickupSlots: Array<{
    id: string;
    slotStart: string;
    slotEnd: string;
    maxBookings: number;
    bookedCount: number;
    remainingCapacity: number;
  }>;
}

export interface NearbyProduceRow {
  id: string;
  supplierId: string;
  farmId: string | null;
  crop: string;
  quantity: number;
  unit: string;
  listingTier: string;
  minOrderQty: number;
  maxOrderQty: number | null;
  harvestDate: Date;
  availableFrom: Date | null;
  availableUntil: Date | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  pickupPointName: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  qualityGrade: string;
  expectedPrice: number;
  status: string;
  distanceKm: number;
  supplierName: string;
  supplierLocation: string | null;
  supplierVerified: boolean;
  primaryPhotoUrl: string | null;
}

export class GeoService {
  async syncUserLocationGeo(userId: string, lat: number, lng: number): Promise<void> {
    if (!isValidCoordinates(lat, lng)) {
      throw new Error('INVALID_COORDINATES');
    }
    await prisma.$executeRaw`
      UPDATE "User"
      SET "latitude" = ${lat},
          "longitude" = ${lng},
          "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
      WHERE "id" = ${userId}
    `;
  }

  async syncFarmLocationGeo(farmId: string, lat: number, lng: number): Promise<void> {
    if (!isValidCoordinates(lat, lng)) {
      throw new Error('INVALID_COORDINATES');
    }
    await prisma.$executeRaw`
      UPDATE "Farm"
      SET "latitude" = ${lat},
          "longitude" = ${lng},
          "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
      WHERE "id" = ${farmId}
    `;
  }

  async syncProduceLocationGeo(produceId: string, lat: number, lng: number): Promise<void> {
    if (!isValidCoordinates(lat, lng)) {
      throw new Error('INVALID_COORDINATES');
    }
    await prisma.$executeRaw`
      UPDATE "Produce"
      SET "latitude" = ${lat},
          "longitude" = ${lng},
          "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
      WHERE "id" = ${produceId}
    `;
  }

  async syncProducePickupGeo(produceId: string, lat: number, lng: number): Promise<void> {
    if (!isValidCoordinates(lat, lng)) {
      throw new Error('INVALID_COORDINATES');
    }
    await prisma.$executeRaw`
      UPDATE "Produce"
      SET "pickupLat" = ${lat},
          "pickupLng" = ${lng},
          "pickupGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
      WHERE "id" = ${produceId}
    `;
  }

  async findNearbyProduce(params: {
    lat: number;
    lng: number;
    radiusKm: number;
    crop?: string;
    grade?: string;
    listingTier?: ListingTier;
    unit?: ProduceUnit;
    verifiedOnly?: boolean;
    availableNow?: boolean;
  }): Promise<NearbyProduceRow[]> {
    if (!isValidCoordinates(params.lat, params.lng)) {
      throw new Error('INVALID_COORDINATES');
    }
    const radiusMeters = params.radiusKm * 1000;
    const cropFilter = params.crop ? `%${normalizeCrop(params.crop)}%` : null;

    const rows = await prisma.$queryRaw<Array<NearbyProduceRow & { distanceKm: number | string }>>(Prisma.sql`
      SELECT
        p."id",
        p."supplierId",
        p."farmId",
        p."crop",
        p."quantity",
        p."unit"::text AS "unit",
        p."listingTier"::text AS "listingTier",
        p."minOrderQty",
        p."maxOrderQty",
        p."harvestDate",
        p."availableFrom",
        p."availableUntil",
        p."location",
        p."latitude",
        p."longitude",
        p."pickupPointName",
        p."pickupLat",
        p."pickupLng",
        p."qualityGrade",
        p."expectedPrice",
        p."status"::text AS "status",
        ROUND((ST_Distance(COALESCE(p."pickupGeo", p."locationGeo"), ST_SetSRID(ST_MakePoint(${params.lng}, ${params.lat}), 4326)::geography) / 1000.0)::numeric, 2) AS "distanceKm",
        u."name" AS "supplierName",
        u."location" AS "supplierLocation",
        (u."verificationStatus" = 'VERIFIED'::"VerificationStatus") AS "supplierVerified",
        u."averageRating" AS "supplierRating",
        u."ratingCount" AS "supplierRatingCount",
        (
          SELECT pp."thumbnailUrl"
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
          ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          LIMIT 1
        ) AS "primaryPhotoUrl",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', pp."id",
              'publicUrl', pp."publicUrl",
              'thumbnailUrl', pp."thumbnailUrl",
              'isPrimary', pp."isPrimary"
            ) ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          )
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
        ), '[]'::json) AS "photosJson",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', ps."id",
              'slotStart', to_char(ps."slotStart" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'slotEnd', to_char(ps."slotEnd" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'maxBookings', ps."maxBookings",
              'bookedCount', ps."bookedCount"
            ) ORDER BY ps."slotStart" ASC
          )
          FROM "PickupSlot" ps
          WHERE ps."produceId" = p."id"
            AND ps."isActive" = true
            AND ps."slotEnd" > NOW()
            AND ps."bookedCount" < ps."maxBookings"
        ), '[]'::json) AS "slotsJson"
      FROM "Produce" p
      INNER JOIN "User" u ON u."id" = p."supplierId"
      WHERE p."status" = 'AVAILABLE'::"ProduceStatus"
        AND p."quantity" > 0
        AND COALESCE(p."pickupGeo", p."locationGeo") IS NOT NULL
        AND ST_DWithin(
          COALESCE(p."pickupGeo", p."locationGeo"),
          ST_SetSRID(ST_MakePoint(${params.lng}, ${params.lat}), 4326)::geography,
          ${radiusMeters}
        )
        ${cropFilter ? Prisma.sql`AND LOWER(p."crop") LIKE ${cropFilter}` : Prisma.empty}
        ${params.verifiedOnly ? Prisma.sql`AND u."verificationStatus" = 'VERIFIED'::"VerificationStatus"` : Prisma.empty}
        ${params.unit ? Prisma.sql`AND p."unit" = ${params.unit}::"ProduceUnit"` : Prisma.empty}
        ${params.listingTier && params.listingTier !== ListingTier.BOTH ? Prisma.sql`AND (p."listingTier" = ${params.listingTier}::"ListingTier" OR p."listingTier" = 'BOTH'::"ListingTier")` : Prisma.empty}
        ${params.availableNow ? Prisma.sql`AND (p."availableFrom" IS NULL OR p."availableFrom" <= NOW()) AND (p."availableUntil" IS NULL OR p."availableUntil" >= NOW())` : Prisma.empty}
      ORDER BY "distanceKm" ASC, p."createdAt" DESC
    `);

    const formatted = rows.map(r => ({
      ...r,
      distanceKm: Number(r.distanceKm),
    }));

    if (params.grade) {
      const targetGrade = normalizeGrade(params.grade);
      return formatted.filter(r => normalizeGrade(r.qualityGrade) === targetGrade);
    }

    return formatted;
  }

  async findCorridorProduce(params: {
    startLat: number;
    startLng: number;
    endLat: number;
    endLng: number;
    bufferKm: number;
    crop?: string;
  }): Promise<NearbyProduceRow[]> {
    if (!isValidCoordinates(params.startLat, params.startLng) || !isValidCoordinates(params.endLat, params.endLng)) {
      throw new Error('INVALID_COORDINATES');
    }
    const bufferMeters = params.bufferKm * 1000;
    const cropFilter = params.crop ? `%${normalizeCrop(params.crop)}%` : null;

    const rows = await prisma.$queryRaw<Array<NearbyProduceRow & { distanceKm: number | string }>>(Prisma.sql`
      WITH route_line AS (
        SELECT ST_MakeLine(
          ST_SetSRID(ST_MakePoint(${params.startLng}, ${params.startLat}), 4326),
          ST_SetSRID(ST_MakePoint(${params.endLng}, ${params.endLat}), 4326)
        )::geography AS geom
      )
      SELECT
        p."id",
        p."supplierId",
        p."farmId",
        p."crop",
        p."quantity",
        p."unit"::text AS "unit",
        p."listingTier"::text AS "listingTier",
        p."minOrderQty",
        p."maxOrderQty",
        p."harvestDate",
        p."availableFrom",
        p."availableUntil",
        p."location",
        p."latitude",
        p."longitude",
        p."pickupPointName",
        p."pickupLat",
        p."pickupLng",
        p."qualityGrade",
        p."expectedPrice",
        p."status"::text AS "status",
        ROUND((ST_Distance(COALESCE(p."pickupGeo", p."locationGeo"), r.geom) / 1000.0)::numeric, 2) AS "distanceKm",
        u."name" AS "supplierName",
        u."location" AS "supplierLocation",
        (u."verificationStatus" = 'VERIFIED'::"VerificationStatus") AS "supplierVerified",
        u."averageRating" AS "supplierRating",
        u."ratingCount" AS "supplierRatingCount",
        (
          SELECT pp."thumbnailUrl"
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
          ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          LIMIT 1
        ) AS "primaryPhotoUrl",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', pp."id",
              'publicUrl', pp."publicUrl",
              'thumbnailUrl', pp."thumbnailUrl",
              'isPrimary', pp."isPrimary"
            ) ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          )
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
        ), '[]'::json) AS "photosJson",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', ps."id",
              'slotStart', to_char(ps."slotStart" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'slotEnd', to_char(ps."slotEnd" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'maxBookings', ps."maxBookings",
              'bookedCount', ps."bookedCount"
            ) ORDER BY ps."slotStart" ASC
          )
          FROM "PickupSlot" ps
          WHERE ps."produceId" = p."id"
            AND ps."isActive" = true
            AND ps."slotEnd" > NOW()
            AND ps."bookedCount" < ps."maxBookings"
        ), '[]'::json) AS "slotsJson"
      FROM "Produce" p
      INNER JOIN "User" u ON u."id" = p."supplierId"
      CROSS JOIN route_line r
      WHERE p."status" = 'AVAILABLE'::"ProduceStatus"
        AND p."quantity" > 0
        AND COALESCE(p."pickupGeo", p."locationGeo") IS NOT NULL
        AND ST_DWithin(COALESCE(p."pickupGeo", p."locationGeo"), r.geom, ${bufferMeters})
        ${cropFilter ? Prisma.sql`AND LOWER(p."crop") LIKE ${cropFilter}` : Prisma.empty}
      ORDER BY "distanceKm" ASC
    `);

    return rows.map(r => ({
      ...r,
      distanceKm: Number(r.distanceKm),
    }));
  }

  async searchRouteCorridorProduce(params: {
    coordinates: [number, number][];
    routeDurationSeconds: number;
    routeKeySalt: string;
    corridorRadiusKm: number;
    departureTime?: Date;
    crop?: string;
    verifiedOnly?: boolean;
    maxDetourMinutes?: number;
    sortBy?: RankingSortOption;
  }): Promise<{ produce: CorridorProduceResult[]; cacheHits: number }> {
    const validCoords = params.coordinates.filter(([lng, lat]) => isValidCoordinates(lat, lng));
    if (validCoords.length < 2) {
      throw new Error('INVALID_COORDINATES');
    }
    const wkt = `LINESTRING(${validCoords.map(([lng, lat]) => `${lng} ${lat}`).join(', ')})`;
    const bufferMeters = params.corridorRadiusKm * 1000;
    const cropFilter = params.crop ? `%${normalizeCrop(params.crop)}%` : null;

    const rawRows = await prisma.$queryRaw<
      Array<
        NearbyProduceRow & {
          distanceKm: number | string;
          availableNowQty: number | string;
          routeFraction: number | string;
          pickupInstructions: string | null;
          supplierRating: number | string;
          supplierRatingCount: number | string;
          photosJson: Array<{
            id: string;
            publicUrl: string;
            thumbnailUrl: string;
            isPrimary: boolean;
          }>;
          slotsJson: Array<{
            id: string;
            slotStart: string;
            slotEnd: string;
            maxBookings: number;
            bookedCount: number;
          }>;
        }
      >
    >(Prisma.sql`
      WITH route_line AS (
        SELECT
          ST_GeomFromText(${wkt}, 4326) AS geom_4326,
          ST_GeomFromText(${wkt}, 4326)::geography AS geog
      )
      SELECT
        p."id",
        p."supplierId",
        p."farmId",
        p."crop",
        p."quantity",
        p."unit"::text AS "unit",
        p."listingTier"::text AS "listingTier",
        p."minOrderQty",
        p."maxOrderQty",
        p."harvestDate",
        p."availableFrom",
        p."availableUntil",
        p."location",
        p."latitude",
        p."longitude",
        p."pickupPointName",
        p."pickupInstructions",
        p."pickupLat",
        p."pickupLng",
        p."qualityGrade",
        p."expectedPrice",
        p."status"::text AS "status",
        ROUND((ST_Distance(COALESCE(p."pickupGeo", p."locationGeo"), r.geog) / 1000.0)::numeric, 2) AS "distanceKm",
        ST_LineLocatePoint(r.geom_4326, COALESCE(p."pickupGeo", p."locationGeo")::geometry) AS "routeFraction",
        GREATEST(
          0,
          ROUND((p."quantity" - COALESCE((
            SELECT SUM(sr."quantity")
            FROM "StockReservation" sr
            WHERE sr."produceId" = p."id"
              AND sr."status" = 'ACTIVE'::"ReservationStatus"
              AND sr."expiresAt" > NOW()
          ), 0))::numeric, 3)
        ) AS "availableNowQty",
        u."name" AS "supplierName",
        u."location" AS "supplierLocation",
        (u."verificationStatus" = 'VERIFIED'::"VerificationStatus") AS "supplierVerified",
        u."averageRating" AS "supplierRating",
        u."ratingCount" AS "supplierRatingCount",
        (
          SELECT pp."thumbnailUrl"
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
          ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          LIMIT 1
        ) AS "primaryPhotoUrl",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', pp."id",
              'publicUrl', pp."publicUrl",
              'thumbnailUrl', pp."thumbnailUrl",
              'isPrimary', pp."isPrimary"
            ) ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          )
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
        ), '[]'::json) AS "photosJson",
        COALESCE((
          SELECT json_agg(
            json_build_object(
              'id', ps."id",
              'slotStart', to_char(ps."slotStart" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'slotEnd', to_char(ps."slotEnd" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'maxBookings', ps."maxBookings",
              'bookedCount', ps."bookedCount"
            ) ORDER BY ps."slotStart" ASC
          )
          FROM "PickupSlot" ps
          WHERE ps."produceId" = p."id"
            AND ps."isActive" = true
            AND ps."slotEnd" > NOW()
            AND ps."bookedCount" < ps."maxBookings"
        ), '[]'::json) AS "slotsJson"
      FROM "Produce" p
      INNER JOIN "User" u ON u."id" = p."supplierId"
      CROSS JOIN route_line r
      WHERE p."status" = 'AVAILABLE'::"ProduceStatus"
        AND p."quantity" > 0
        AND COALESCE(p."pickupGeo", p."locationGeo") IS NOT NULL
        AND ST_DWithin(COALESCE(p."pickupGeo", p."locationGeo"), r.geog, ${bufferMeters})
        ${cropFilter ? Prisma.sql`AND LOWER(p."crop") LIKE ${cropFilter}` : Prisma.empty}
        ${params.verifiedOnly ? Prisma.sql`AND u."verificationStatus" = 'VERIFIED'::"VerificationStatus"` : Prisma.empty}
      ORDER BY "routeFraction" ASC, "distanceKm" ASC
    `);

    const positiveRows = rawRows.filter(r => Number(r.availableNowQty) > 0);
    if (positiveRows.length === 0) {
      return { produce: [], cacheHits: 0 };
    }

    const benchmarkMap = await rankingService.getCropBenchmarkMap(positiveRows.map(r => r.crop));

    const detours = await Promise.all(
      positiveRows.map(row => {
        const pLat = row.pickupLat ?? row.latitude;
        const pLng = row.pickupLng ?? row.longitude;
        if (pLat !== null && pLng !== null && isValidCoordinates(pLat, pLng)) {
          return getCachedDetourEstimate(
            params.routeKeySalt,
            validCoords,
            params.routeDurationSeconds,
            { lat: pLat, lng: pLng }
          );
        }
        return Promise.resolve({
          detourDistanceMeters: Math.round(Number(row.distanceKm) * 2000),
          detourDurationSeconds: Math.max(120, Math.round(Number(row.distanceKm) * 180)),
          detourMinutes: Math.max(2, Math.round(Number(row.distanceKm) * 30) / 10),
          pickupEtaMinutesFromStart: Math.round((Number(row.routeFraction) * params.routeDurationSeconds) / 60),
          cacheHit: false,
        });
      })
    );

    let cacheHits = 0;
    const enriched: CorridorProduceResult[] = [];
    for (let i = 0; i < positiveRows.length; i++) {
      const row = positiveRows[i];
      const detour = detours[i];

      if (detour.cacheHit) cacheHits += 1;

      if (
        typeof params.maxDetourMinutes === 'number' &&
        detour.detourMinutes > params.maxDetourMinutes
      ) {
        continue;
      }

      const estimatedPickupTime = params.departureTime
        ? new Date(params.departureTime.getTime() + detour.pickupEtaMinutesFromStart * 60_000).toISOString()
        : null;

      const produceSlots = (Array.isArray(row.slotsJson) ? row.slotsJson : []).map(s => ({
        id: s.id,
        slotStart: s.slotStart,
        slotEnd: s.slotEnd,
        maxBookings: Number(s.maxBookings),
        bookedCount: Number(s.bookedCount),
        remainingCapacity: Number(s.maxBookings) - Number(s.bookedCount),
      }));

      const supplierRating = Number(row.supplierRating || 0);
      const supplierRatingCount = Number(row.supplierRatingCount || 0);
      const ranked = rankingService.scoreCandidate({
        distanceKm: Number(row.distanceKm),
        detourMinutes: detour.detourMinutes,
        harvestDate: row.harvestDate,
        availableUntil: row.availableUntil,
        averageRating: supplierRating,
        ratingCount: supplierRatingCount,
        supplierVerified: Boolean(row.supplierVerified),
        expectedPrice: Number(row.expectedPrice),
        benchmarkRupees: benchmarkMap.get(row.crop.trim().toLowerCase()) ?? null,
        availableQuantity: Number(row.availableNowQty),
      });

      enriched.push({
        ...row,
        distanceKm: Number(row.distanceKm),
        availableNowQty: Number(row.availableNowQty),
        routeFraction: Number(row.routeFraction),
        detourDistanceMeters: detour.detourDistanceMeters,
        detourDurationSeconds: detour.detourDurationSeconds,
        detourMinutes: detour.detourMinutes,
        pickupEtaMinutesFromStart: detour.pickupEtaMinutesFromStart,
        estimatedPickupTime,
        pickupInstructions: row.pickupInstructions,
        supplierRating,
        supplierRatingCount,
        rankingScore: ranked.rankingScore,
        scoreBreakdown: ranked.scoreBreakdown,
        explanationTags: ranked.explanationTags,
        photos: (Array.isArray(row.photosJson) ? row.photosJson : []).map(ph => ({
          id: ph.id,
          publicUrl: ph.publicUrl,
          thumbnailUrl: ph.thumbnailUrl,
          isPrimary: Boolean(ph.isPrimary),
        })),
        pickupSlots: produceSlots,
      });
    }

    const sortBy: RankingSortOption = params.sortBy || 'recommended';
    enriched.sort((a, b) => {
      if (sortBy === 'detour') return a.detourMinutes - b.detourMinutes || b.rankingScore - a.rankingScore;
      if (sortBy === 'price_asc') return a.expectedPrice - b.expectedPrice || b.rankingScore - a.rankingScore;
      if (sortBy === 'rating') return b.supplierRating - a.supplierRating || b.rankingScore - a.rankingScore;
      if (sortBy === 'freshness') return b.scoreBreakdown.freshnessScore - a.scoreBreakdown.freshnessScore || b.rankingScore - a.rankingScore;
      return b.rankingScore - a.rankingScore || a.detourMinutes - b.detourMinutes;
    });

    return { produce: enriched, cacheHits };
  }

  async adHocCorridorSearch(params: {
    originLat: number;
    originLng: number;
    destinationLat: number;
    destinationLng: number;
    departureTime?: Date;
    corridorRadiusKm: number;
    crop?: string;
    verifiedOnly?: boolean;
    maxDetourMinutes?: number;
    sortBy?: RankingSortOption;
  }) {
    if (
      !isValidCoordinates(params.originLat, params.originLng) ||
      !isValidCoordinates(params.destinationLat, params.destinationLng)
    ) {
      throw new Error('INVALID_COORDINATES');
    }

    const route = await getCachedCorridorRoute(
      { lat: params.originLat, lng: params.originLng },
      { lat: params.destinationLat, lng: params.destinationLng }
    );
    const salt = `${params.originLat.toFixed(4)},${params.originLng.toFixed(4)}->${params.destinationLat.toFixed(4)},${params.destinationLng.toFixed(4)}`;
    const result = await this.searchRouteCorridorProduce({
      coordinates: route.coordinates,
      routeDurationSeconds: route.durationSeconds,
      routeKeySalt: salt,
      corridorRadiusKm: params.corridorRadiusKm,
      departureTime: params.departureTime,
      crop: params.crop,
      verifiedOnly: params.verifiedOnly,
      maxDetourMinutes: params.maxDetourMinutes,
      sortBy: params.sortBy,
    });

    return {
      route: {
        distanceMeters: route.distanceMeters,
        durationSeconds: route.durationSeconds,
        encodedPolyline: route.encodedPolyline,
        coordinates: route.coordinates,
        provider: route.provider,
        cacheHit: Boolean(route.cacheHit),
        isSimulation: route.isSimulation,
      },
      detourCacheHits: result.cacheHits,
      produce: result.produce,
    };
  }
}

export const geoService = new GeoService();
