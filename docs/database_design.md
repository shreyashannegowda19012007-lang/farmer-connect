# Database Design: Farmer Connect

This document outlines the PostgreSQL + PostGIS Prisma schema (`server/prisma/schema.prisma`) and baseline migration (`server/prisma/migrations/0001_init_postgresql_postgis/migration.sql`).

## 1. Native PostgreSQL Enums
- `Role`: `FARMER`, `FPO`, `BUYER`, `TRAVELLER`, `ADMIN`
- `ProduceStatus`: `AVAILABLE`, `SOLD`, `EXPIRED`, `DRAFT`
- `RequirementStatus`: `OPEN`, `FULFILLED`, `CANCELLED`
- `OrderStatus`: `PENDING`, `CONFIRMED`, `PROCESSING`, `PICKUP`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`
- `PaymentStatus`: `PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `REFUNDED`, `CANCELLED`
- `EscrowEntryType`: `ESCROW_LOCKED`, `ESCROW_RELEASED`, `ESCROW_CANCELLED`
- `VerificationStatus`: `UNVERIFIED`, `PENDING`, `VERIFIED`, `REJECTED`
- `AuditAction`: `USER_REGISTERED`, `USER_LOGIN_SUCCESS`, `USER_LOGIN_FAILED`, `OTP_REQUESTED`, `OTP_VERIFIED`, `TOKEN_REFRESHED`, `TOKEN_REVOKED`, `PRODUCE_CREATED`, `PRODUCE_UPDATED`, `PRODUCE_DELETED`, `REQUIREMENT_CREATED`, `ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `PAYMENT_CREATED`, `PAYMENT_SIMULATED`, `ESCROW_LOCKED`, `ESCROW_RELEASED`, `ESCROW_CANCELLED`

## 2. Core Entities & Spatial Support
- **`User`**: `id`, `email` (optional unique for phone-only accounts), `passwordHash`, `phone` (unique E.164), `phoneVerified`, `name`, `location`, `latitude`, `longitude`, PostGIS `locationGeo` (`geography(Point, 4326)` + GIST index), `role`, `verificationStatus`.
- **`Farm`**: `id`, `ownerId`, `name`, `address`, `latitude`, `longitude`, PostGIS `locationGeo` + GIST index, `verificationStatus`.
- **`Produce`**: Inventory batches linked to `User` and optional `Farm`, with `latitude`, `longitude`, PostGIS `locationGeo` + GIST index, and `CHECK` constraints (`quantity >= 0`, `expectedPrice > 0`).
- **`Requirement`**: Buyer procurement demand (`crop`, `quantity >= 0`, `qualityGrade`, `deliveryLocation`, `status`).
- **`Order` & `OrderEvent`**: Transactional order records and chronological audit timeline (`agreedQuantity > 0`, `agreedPrice > 0`).
- **`Payment`**: Simulated payment amounts stored in integer paise (`amount > 0`), with partial unique index `"idx_payment_one_active_per_order"` (`WHERE "status" IN ('PENDING', 'AUTHORIZED', 'CAPTURED')`).
- **`EscrowLedger`**: Append-only simulated double-entry accounting ledger with `@@unique([paymentId, entryType])` and unique `idempotencyKey`.
- **`RefreshToken`**: SHA-256 hashed rotating refresh tokens with `familyId`, `replacedByTokenId`, and `revokedAt` reuse-detection tracking.
- **`OtpCode`**: HMAC-SHA256 hashed 6-digit OTP records (`expiresAt`, `attempts`, `maxAttempts`, `consumedAt`).
- **`AuditLog`**: Immutable audit trail indexed by `(actorId, createdAt)`, `(entityType, entityId)`, and `(action, createdAt)`.

## 3. Migrations & Seeding
- **Extensions:** `postgis` and `uuid-ossp` enabled automatically in migration SQL.
- **Apply Migrations:** `npx prisma migrate deploy`
- **Seed Demo Data:** `npm run seed` (populates demo accounts with Karnataka coordinates, PostGIS points, sample farm, produce, requirement, and confirmed order).
