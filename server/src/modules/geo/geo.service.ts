import { ListingTier, Prisma, ProduceUnit } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { isValidCoordinates, normalizeCrop, normalizeGrade } from '../../utils/validation';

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
        (
          SELECT pp."thumbnailUrl"
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
          ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          LIMIT 1
        ) AS "primaryPhotoUrl"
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
        (
          SELECT pp."thumbnailUrl"
          FROM "ProducePhoto" pp
          WHERE pp."produceId" = p."id"
          ORDER BY pp."isPrimary" DESC, pp."sortOrder" ASC
          LIMIT 1
        ) AS "primaryPhotoUrl"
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
}

export const geoService = new GeoService();
