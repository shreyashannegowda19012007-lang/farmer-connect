-- Phase 6: Bengaluru-Mysuru NH275 Pilot Corridor, KPI Snapshots, Soft-Launch Beta Invites,
-- Feature Flags, Product Analytics Events & DPDP Privacy / Account Deletion

-- 1. Enums
DO $$ BEGIN CREATE TYPE "PilotStage" AS ENUM ('CLOSED_BETA', 'OPEN_CORRIDOR', 'PAUSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "DeletionRequestStatus" AS ENUM ('COMPLETED', 'BLOCKED_ACTIVE_OBLIGATIONS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend AuditAction Enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PILOT_CONFIG_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BETA_INVITE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BETA_INVITE_REDEEMED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ACCOUNT_DELETION_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ACCOUNT_DELETION_BLOCKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'KPI_SNAPSHOT_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SECURITY_AUDIT_RUN';

-- 3. Extend User Table for DPDP Consent & Anonymized Account Deletion
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "anonymizedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "betaInviteCodeUsed" TEXT,
  ADD COLUMN IF NOT EXISTS "consentAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "consentVersion" TEXT;

-- 4. PilotCorridor Table
CREATE TABLE IF NOT EXISTS "PilotCorridor" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "stage" "PilotStage" NOT NULL DEFAULT 'OPEN_CORRIDOR',
  "centerLat" DOUBLE PRECISION NOT NULL,
  "centerLng" DOUBLE PRECISION NOT NULL,
  "corridorRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 15,
  "payoutSlaHours" INTEGER NOT NULL DEFAULT 24,
  "targetVerifiedFarmers" INTEGER NOT NULL DEFAULT 50,
  "targetMonthlyBookings" INTEGER NOT NULL DEFAULT 1000,
  "targetPickupCompletionBps" INTEGER NOT NULL DEFAULT 8500,
  "targetPaymentSuccessBps" INTEGER NOT NULL DEFAULT 9500,
  "targetPayoutSlaBps" INTEGER NOT NULL DEFAULT 9800,
  "targetAppRating" DOUBLE PRECISION NOT NULL DEFAULT 4.0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PilotCorridor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PilotCorridor_code_key" ON "PilotCorridor"("code");

-- 5. BetaInviteCode Table with atomic usage bounds check
CREATE TABLE IF NOT EXISTS "BetaInviteCode" (
  "id" TEXT NOT NULL,
  "corridorId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "allowedRole" "Role",
  "maxUses" INTEGER NOT NULL DEFAULT 10,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BetaInviteCode_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BetaInviteCode_usage_check" CHECK ("maxUses" > 0 AND "usedCount" >= 0 AND "usedCount" <= "maxUses"),
  CONSTRAINT "BetaInviteCode_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "PilotCorridor"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BetaInviteCode_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "BetaInviteCode_code_key" ON "BetaInviteCode"("code");
CREATE INDEX IF NOT EXISTS "BetaInviteCode_corridorId_isActive_idx" ON "BetaInviteCode"("corridorId", "isActive");

-- 6. FeatureFlag Table with 0..100 rollout check
CREATE TABLE IF NOT EXISTS "FeatureFlag" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "description" TEXT NOT NULL,
  "rolloutPercent" INTEGER NOT NULL DEFAULT 100,
  "metadata" JSONB,
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeatureFlag_rollout_check" CHECK ("rolloutPercent" >= 0 AND "rolloutPercent" <= 100),
  CONSTRAINT "FeatureFlag_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FeatureFlag_key_key" ON "FeatureFlag"("key");

-- 7. PilotDailyMetricSnapshot Table
CREATE TABLE IF NOT EXISTS "PilotDailyMetricSnapshot" (
  "id" TEXT NOT NULL,
  "corridorId" TEXT NOT NULL,
  "snapshotDate" TIMESTAMP(3) NOT NULL,
  "activeVerifiedFarmers" INTEGER NOT NULL,
  "bookingsCount30d" INTEGER NOT NULL,
  "pickupCompletedCount" INTEGER NOT NULL,
  "pickupEligibleCount" INTEGER NOT NULL,
  "pickupCompletionRateBps" INTEGER NOT NULL,
  "noShowCount" INTEGER NOT NULL,
  "noShowRateBps" INTEGER NOT NULL,
  "paymentSucceededCount" INTEGER NOT NULL,
  "paymentAttemptedCount" INTEGER NOT NULL,
  "paymentSuccessRateBps" INTEGER NOT NULL,
  "payoutOnTimeCount" INTEGER NOT NULL,
  "payoutTotalCount" INTEGER NOT NULL,
  "payoutSlaRateBps" INTEGER NOT NULL,
  "averageAppRating" DOUBLE PRECISION NOT NULL,
  "openSupportTickets" INTEGER NOT NULL,
  "openDisputes" INTEGER NOT NULL,
  "gmvPaise" BIGINT NOT NULL,
  "platformRevenuePaise" BIGINT NOT NULL,
  "refundedPaise" BIGINT NOT NULL,
  "allTargetsMet" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PilotDailyMetricSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PilotDailyMetricSnapshot_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "PilotCorridor"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PilotDailyMetricSnapshot_corridorId_snapshotDate_key" ON "PilotDailyMetricSnapshot"("corridorId", "snapshotDate");
CREATE INDEX IF NOT EXISTS "PilotDailyMetricSnapshot_snapshotDate_idx" ON "PilotDailyMetricSnapshot"("snapshotDate");

-- 8. AnalyticsEvent Table
CREATE TABLE IF NOT EXISTS "AnalyticsEvent" (
  "id" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "userId" TEXT,
  "role" "Role",
  "corridorCode" TEXT,
  "entityType" TEXT,
  "entityId" TEXT,
  "properties" JSONB,
  "requestId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AnalyticsEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AnalyticsEvent_eventName_createdAt_idx" ON "AnalyticsEvent"("eventName", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_corridorCode_createdAt_idx" ON "AnalyticsEvent"("corridorCode", "createdAt");
CREATE INDEX IF NOT EXISTS "AnalyticsEvent_userId_createdAt_idx" ON "AnalyticsEvent"("userId", "createdAt");
