-- Phase 7: Event Analytics, Real AI Vision Grading, Price/Demand Models,
-- Grounded LLM Assistant & Personalised Recommendations

-- 1. Enums
DO $$ BEGIN CREATE TYPE "AiExecutionMode" AS ENUM ('LIVE_AI', 'STATISTICAL_MODEL', 'FALLBACK_SIMULATION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "QualityAssessmentSource" AS ENUM ('HOSTED_VISION_API', 'IMAGE_HEURISTIC_FALLBACK', 'MANUAL_OVERRIDE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RecommendationType" AS ENUM ('CROP_LISTING_PRICE', 'DEMAND_OPPORTUNITY', 'CORRIDOR_PRODUCE', 'REORDER_SUGGESTION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend AuditAction Enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUALITY_ASSESSMENT_RUN';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRICE_MODEL_TRAINED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FORECAST_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'AI_EVALUATION_RUN';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAREHOUSE_EXPORT_RUN';

-- 3. QualityAssessment Table
CREATE TABLE IF NOT EXISTS "QualityAssessment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "produceId" TEXT,
  "imageStorageKey" TEXT,
  "imageUrl" TEXT,
  "cropHint" TEXT,
  "predictedCrop" TEXT NOT NULL,
  "predictedGrade" TEXT NOT NULL,
  "freshnessScore" INTEGER NOT NULL,
  "defectTags" JSONB NOT NULL,
  "confidenceScore" DOUBLE PRECISION NOT NULL,
  "source" "QualityAssessmentSource" NOT NULL,
  "mode" "AiExecutionMode" NOT NULL,
  "provider" TEXT NOT NULL,
  "modelVersion" TEXT NOT NULL,
  "latencyMs" INTEGER NOT NULL,
  "groundTruthGrade" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QualityAssessment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QualityAssessment_score_check" CHECK (
    "freshnessScore" >= 0 AND "freshnessScore" <= 100
    AND "confidenceScore" >= 0 AND "confidenceScore" <= 1
  ),
  CONSTRAINT "QualityAssessment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "QualityAssessment_produceId_fkey" FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "QualityAssessment_userId_createdAt_idx" ON "QualityAssessment"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "QualityAssessment_produceId_idx" ON "QualityAssessment"("produceId");

-- 4. MarketPricePoint Table
CREATE TABLE IF NOT EXISTS "MarketPricePoint" (
  "id" TEXT NOT NULL,
  "crop" TEXT NOT NULL,
  "grade" TEXT NOT NULL,
  "region" TEXT NOT NULL,
  "corridorCode" TEXT,
  "pricePaisePerKg" INTEGER NOT NULL,
  "volumeKg" DOUBLE PRECISION NOT NULL,
  "source" TEXT NOT NULL,
  "recordedDate" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketPricePoint_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketPricePoint_values_check" CHECK ("pricePaisePerKg" > 0 AND "volumeKg" >= 0)
);

CREATE INDEX IF NOT EXISTS "MarketPricePoint_crop_region_recordedDate_idx" ON "MarketPricePoint"("crop", "region", "recordedDate");
CREATE INDEX IF NOT EXISTS "MarketPricePoint_crop_recordedDate_idx" ON "MarketPricePoint"("crop", "recordedDate");

-- 5. AiModelEvaluation Table
CREATE TABLE IF NOT EXISTS "AiModelEvaluation" (
  "id" TEXT NOT NULL,
  "featureName" TEXT NOT NULL,
  "modelVersion" TEXT NOT NULL,
  "mode" "AiExecutionMode" NOT NULL,
  "sampleCount" INTEGER NOT NULL,
  "primaryMetricName" TEXT NOT NULL,
  "primaryMetricValue" DOUBLE PRECISION NOT NULL,
  "targetThreshold" DOUBLE PRECISION NOT NULL,
  "passedTarget" BOOLEAN NOT NULL,
  "details" JSONB NOT NULL,
  "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiModelEvaluation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AiModelEvaluation_featureName_evaluatedAt_idx" ON "AiModelEvaluation"("featureName", "evaluatedAt");

-- 6. AssistantConversation & AssistantMessage Tables
CREATE TABLE IF NOT EXISTS "AssistantConversation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "Role" NOT NULL,
  "title" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantConversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssistantConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AssistantConversation_userId_updatedAt_idx" ON "AssistantConversation"("userId", "updatedAt");

CREATE TABLE IF NOT EXISTS "AssistantMessage" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "sender" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "mode" "AiExecutionMode",
  "provider" TEXT,
  "contextRefs" JSONB,
  "latencyMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssistantMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssistantMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AssistantConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AssistantMessage_conversationId_createdAt_idx" ON "AssistantMessage"("conversationId", "createdAt");

-- 7. UserRecommendation Table
CREATE TABLE IF NOT EXISTS "UserRecommendation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "RecommendationType" NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "entityType" TEXT,
  "entityId" TEXT,
  "score" DOUBLE PRECISION NOT NULL,
  "reasonTags" JSONB NOT NULL,
  "dismissedAt" TIMESTAMP(3),
  "clickedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserRecommendation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserRecommendation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "UserRecommendation_userId_dismissedAt_expiresAt_idx" ON "UserRecommendation"("userId", "dismissedAt", "expiresAt");
