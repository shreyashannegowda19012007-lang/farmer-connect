-- Phase 8: Multi-Corridor Expansion, Pluggable Maps Providers & Telemetry,
-- Logistics Webhooks + Live GPS Tracking, and B2B Bulk Volume & Standing Orders

-- 1. New Enums
DO $$ BEGIN CREATE TYPE "MapsProviderType" AS ENUM ('MOCK', 'GOOGLE', 'MAPBOX', 'OLA_MAPS', 'OSRM'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "LogisticsProviderType" AS ENUM ('MOCK', 'PORTER', 'DELHIVERY', 'SHADOWFAX'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ShipmentStatus" AS ENUM ('CREATED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "StandingOrderCadence" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "StandingOrderStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend AuditAction Enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CORRIDOR_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MAPS_PROVIDER_SWITCHED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHIPMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHIPMENT_WEBHOOK_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHIPMENT_WEBHOOK_INVALID';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STANDING_ORDER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STANDING_ORDER_EXECUTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STANDING_ORDER_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FINOPS_BUDGET_CHECKED';

-- 3. Extend PilotCorridor and Produce
ALTER TABLE "PilotCorridor"
  ADD COLUMN IF NOT EXISTS "cityOrigin" TEXT NOT NULL DEFAULT 'Bengaluru',
  ADD COLUMN IF NOT EXISTS "cityDestination" TEXT NOT NULL DEFAULT 'Mysuru',
  ADD COLUMN IF NOT EXISTS "state" TEXT NOT NULL DEFAULT 'Karnataka',
  ADD COLUMN IF NOT EXISTS "highwayCode" TEXT,
  ADD COLUMN IF NOT EXISTS "defaultMapsProvider" "MapsProviderType" NOT NULL DEFAULT 'MOCK',
  ADD COLUMN IF NOT EXISTS "launchedAt" TIMESTAMP(3);

ALTER TABLE "Produce"
  ADD COLUMN IF NOT EXISTS "bulkDiscountTiers" JSONB;

-- 4. MapsUsageLog Table
CREATE TABLE IF NOT EXISTS "MapsUsageLog" (
  "id" TEXT NOT NULL,
  "provider" "MapsProviderType" NOT NULL,
  "operation" TEXT NOT NULL,
  "corridorCode" TEXT,
  "cacheHit" BOOLEAN NOT NULL,
  "latencyMs" INTEGER NOT NULL,
  "estimatedCostPaise" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MapsUsageLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MapsUsageLog_nonnegative_check" CHECK ("latencyMs" >= 0 AND "estimatedCostPaise" >= 0)
);

CREATE INDEX IF NOT EXISTS "MapsUsageLog_provider_createdAt_idx" ON "MapsUsageLog"("provider", "createdAt");
CREATE INDEX IF NOT EXISTS "MapsUsageLog_cacheHit_createdAt_idx" ON "MapsUsageLog"("cacheHit", "createdAt");

-- 5. LogisticsShipment Table with PostGIS currentGeo GIST Index
CREATE TABLE IF NOT EXISTS "LogisticsShipment" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "provider" "LogisticsProviderType" NOT NULL DEFAULT 'MOCK',
  "externalTrackingId" TEXT NOT NULL,
  "awbNumber" TEXT,
  "driverName" TEXT,
  "vehicleNumber" TEXT,
  "maskedDriverPhone" TEXT,
  "status" "ShipmentStatus" NOT NULL DEFAULT 'CREATED',
  "currentLat" DOUBLE PRECISION,
  "currentLng" DOUBLE PRECISION,
  "currentGeo" geography(Point, 4326),
  "etaMinutes" INTEGER,
  "lastPingAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogisticsShipment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogisticsShipment_orderId_key" UNIQUE ("orderId"),
  CONSTRAINT "LogisticsShipment_externalTrackingId_key" UNIQUE ("externalTrackingId"),
  CONSTRAINT "LogisticsShipment_coords_check" CHECK (
    ("currentLat" IS NULL OR ("currentLat" >= -90 AND "currentLat" <= 90))
    AND ("currentLng" IS NULL OR ("currentLng" >= -180 AND "currentLng" <= 180))
  ),
  CONSTRAINT "LogisticsShipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LogisticsShipment_status_updatedAt_idx" ON "LogisticsShipment"("status", "updatedAt");
CREATE INDEX IF NOT EXISTS "LogisticsShipment_currentGeo_gix" ON "LogisticsShipment" USING GIST ("currentGeo");

-- 6. ShipmentTrackingPing Table
CREATE TABLE IF NOT EXISTS "ShipmentTrackingPing" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "speedKmh" DOUBLE PRECISION,
  "headingDeg" DOUBLE PRECISION,
  "status" "ShipmentStatus" NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShipmentTrackingPing_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ShipmentTrackingPing_coords_check" CHECK (
    "latitude" >= -90 AND "latitude" <= 90 AND "longitude" >= -180 AND "longitude" <= 180
  ),
  CONSTRAINT "ShipmentTrackingPing_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "LogisticsShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ShipmentTrackingPing_shipmentId_recordedAt_idx" ON "ShipmentTrackingPing"("shipmentId", "recordedAt");

-- 7. LogisticsWebhookEvent Table
CREATE TABLE IF NOT EXISTS "LogisticsWebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" "LogisticsProviderType" NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
  "processedAt" TIMESTAMP(3),
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LogisticsWebhookEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogisticsWebhookEvent_providerEventId_key" UNIQUE ("providerEventId")
);

CREATE INDEX IF NOT EXISTS "LogisticsWebhookEvent_provider_createdAt_idx" ON "LogisticsWebhookEvent"("provider", "createdAt");

-- 8. B2bStandingOrder Table
CREATE TABLE IF NOT EXISTS "B2bStandingOrder" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "produceId" TEXT,
  "crop" TEXT NOT NULL,
  "qualityGrade" TEXT NOT NULL,
  "quantityPerCycle" DOUBLE PRECISION NOT NULL,
  "maxPricePaisePerKg" INTEGER NOT NULL,
  "cadence" "StandingOrderCadence" NOT NULL,
  "deliveryLocation" TEXT NOT NULL,
  "corridorCode" TEXT,
  "status" "StandingOrderStatus" NOT NULL DEFAULT 'ACTIVE',
  "nextRunAt" TIMESTAMP(3) NOT NULL,
  "lastRunAt" TIMESTAMP(3),
  "totalCyclesExecuted" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "B2bStandingOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "B2bStandingOrder_positive_check" CHECK ("quantityPerCycle" > 0 AND "maxPricePaisePerKg" > 0),
  CONSTRAINT "B2bStandingOrder_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "B2bStandingOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "B2bStandingOrder_produceId_fkey" FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "B2bStandingOrder_status_nextRunAt_idx" ON "B2bStandingOrder"("status", "nextRunAt");
CREATE INDEX IF NOT EXISTS "B2bStandingOrder_buyerId_status_idx" ON "B2bStandingOrder"("buyerId", "status");
CREATE INDEX IF NOT EXISTS "B2bStandingOrder_supplierId_status_idx" ON "B2bStandingOrder"("supplierId", "status");
