-- Phase 2: Farmer Onboarding, KYC, FPO Memberships, Rich Listings & Pickup Spatial Points

-- New enums
CREATE TYPE "KycDocumentType" AS ENUM (
    'AADHAAR_FRONT',
    'AADHAAR_BACK',
    'PAN_CARD',
    'BANK_PASSBOOK',
    'FARM_PROOF',
    'SELFIE'
);

CREATE TYPE "KycDocumentStatus" AS ENUM ('UPLOADED', 'VERIFIED', 'REJECTED');

CREATE TYPE "ProduceUnit" AS ENUM (
    'KG',
    'GRAM',
    'QUINTAL',
    'TONNE',
    'CRATE',
    'BUNCH',
    'PIECE',
    'DOZEN'
);

CREATE TYPE "ListingTier" AS ENUM ('RETAIL_SMALL', 'BULK_WHOLESALE', 'BOTH');

-- Extend AuditAction enum cleanly (PG 12+ supports ALTER TYPE ADD VALUE in migrations when unused in same tx)
ALTER TYPE "AuditAction" ADD VALUE 'FARM_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FARM_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'KYC_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE 'KYC_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'KYC_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'KYC_DOCUMENT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'FPO_MEMBER_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'FPO_MEMBER_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'MEDIA_UPLOADED';

-- FarmerProfile
CREATE TABLE "FarmerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "village" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "upiId" TEXT,
    "bankAccountLast4" TEXT,
    "ifscCode" TEXT,
    "kycProviderRef" TEXT,
    "kycSubmittedAt" TIMESTAMP(3),
    "kycReviewedAt" TIMESTAMP(3),
    "kycReviewedById" TEXT,
    "kycRejectionReason" TEXT,
    "fpoId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FarmerProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FarmerProfile_userId_key" ON "FarmerProfile"("userId");

ALTER TABLE "FarmerProfile"
    ADD CONSTRAINT "FarmerProfile_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- KycDocument
CREATE TABLE "KycDocument" (
    "id" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "docType" "KycDocumentType" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "checksumSha256" TEXT NOT NULL,
    "status" "KycDocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "reviewerNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KycDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KycDocument_farmerProfileId_docType_idx" ON "KycDocument"("farmerProfileId", "docType");

ALTER TABLE "KycDocument"
    ADD CONSTRAINT "KycDocument_farmerProfileId_fkey"
    FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- FpoMembership
CREATE TABLE "FpoMembership" (
    "id" TEXT NOT NULL,
    "fpoUserId" TEXT NOT NULL,
    "farmerUserId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "canManageListings" BOOLEAN NOT NULL DEFAULT true,
    "canReceivePayouts" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FpoMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FpoMembership_fpoUserId_farmerUserId_key" ON "FpoMembership"("fpoUserId", "farmerUserId");
CREATE INDEX "FpoMembership_fpoUserId_idx" ON "FpoMembership"("fpoUserId");
CREATE INDEX "FpoMembership_farmerUserId_idx" ON "FpoMembership"("farmerUserId");

ALTER TABLE "FpoMembership"
    ADD CONSTRAINT "FpoMembership_fpoUserId_fkey"
    FOREIGN KEY ("fpoUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FpoMembership"
    ADD CONSTRAINT "FpoMembership_farmerUserId_fkey"
    FOREIGN KEY ("farmerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Extend Produce with rich units, tiers, order limits, availability windows & pickup geo
ALTER TABLE "Produce"
    ADD COLUMN "managedByFpoId" TEXT,
    ADD COLUMN "unit" "ProduceUnit" NOT NULL DEFAULT 'KG',
    ADD COLUMN "listingTier" "ListingTier" NOT NULL DEFAULT 'BOTH',
    ADD COLUMN "minOrderQty" DOUBLE PRECISION NOT NULL DEFAULT 1,
    ADD COLUMN "maxOrderQty" DOUBLE PRECISION,
    ADD COLUMN "availableFrom" TIMESTAMP(3),
    ADD COLUMN "availableUntil" TIMESTAMP(3),
    ADD COLUMN "pickupPointName" TEXT,
    ADD COLUMN "pickupInstructions" TEXT,
    ADD COLUMN "pickupLat" DOUBLE PRECISION,
    ADD COLUMN "pickupLng" DOUBLE PRECISION,
    ADD COLUMN "pickupGeo" geography(Point, 4326);

ALTER TABLE "Produce"
    ADD CONSTRAINT "Produce_managedByFpoId_fkey"
    FOREIGN KEY ("managedByFpoId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Produce"
    ADD CONSTRAINT "Produce_minOrderQty_pos_chk" CHECK ("minOrderQty" > 0),
    ADD CONSTRAINT "Produce_maxOrderQty_chk" CHECK ("maxOrderQty" IS NULL OR "maxOrderQty" >= "minOrderQty"),
    ADD CONSTRAINT "Produce_availability_window_chk" CHECK ("availableUntil" IS NULL OR "availableFrom" IS NULL OR "availableUntil" >= "availableFrom");

CREATE INDEX "Produce_managedByFpoId_idx" ON "Produce"("managedByFpoId");
CREATE INDEX "Produce_listingTier_unit_idx" ON "Produce"("listingTier", "unit");
CREATE INDEX "idx_produce_pickup_geo" ON "Produce" USING GIST ("pickupGeo");

-- ProducePhoto
CREATE TABLE "ProducePhoto" (
    "id" TEXT NOT NULL,
    "produceId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "publicUrl" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProducePhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProducePhoto_produceId_sortOrder_idx" ON "ProducePhoto"("produceId", "sortOrder");

ALTER TABLE "ProducePhoto"
    ADD CONSTRAINT "ProducePhoto_produceId_fkey"
    FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE CASCADE ON UPDATE CASCADE;
