# Phase 1 Security Checklist — Farmer Connect

**Status:** Signed Off (Phase 1 Platform Hardening & Data Foundation)  
**Scope:** PostgreSQL 16 + PostGIS 3.4, Redis 7 + BullMQ, Phone OTP + Refresh Token Rotation, Immutable Audit Logs, Structured Logging, Sentry, and Terraform (AWS Mumbai).  
**Simulation Boundary:** Payment gateway, escrow ledger, deterministic matching, and AI intelligence views remain explicitly labeled as simulated prototype modules until Phases 4 and 7.

---

## 1. Database & Spatial Integrity
- [x] **Native PostgreSQL Enums:** `Role`, `ProduceStatus`, `RequirementStatus`, `OrderStatus`, `PaymentStatus`, `EscrowEntryType`, `VerificationStatus`, and `AuditAction` are enforced as native PostgreSQL types (`server/prisma/schema.prisma`).
- [x] **Partial Unique Index on Active Payments:** `"idx_payment_one_active_per_order"` enforces at most one `PENDING`, `AUTHORIZED`, or `CAPTURED` payment per order at the database level.
- [x] **CHECK Constraints:** Non-negative quantities (`Produce`, `Requirement`) and strictly positive prices/paise amounts (`Produce`, `Order`, `Payment`, `EscrowLedger`) are enforced in SQL (`0001_init_postgresql_postgis/migration.sql`).
- [x] **Parameterized PostGIS Spatial Queries:** `GeoService` uses Prisma `Prisma.sql` / `$queryRaw` parameterized queries with `ST_DWithin` and `ST_Distance` (zero string interpolation) and strict `-90..90` / `-180..180` coordinate validation.
- [x] **GIST Spatial Indexes:** Spatial indexes exist on `"User"("locationGeo")`, `"Farm"("locationGeo")`, and `"Produce"("locationGeo")`.

## 2. Authentication & Session Security
- [x] **Algorithm Pinning & Short-Lived Access JWT:** Access tokens are signed with `HS256` (`15m` default TTL via `JWT_ACCESS_TTL`) and verified strictly with `{ algorithms: ['HS256'] }`.
- [x] **Opaque Rotating Refresh Tokens & Reuse Detection:** `64`-byte cryptographically random refresh tokens (`30d` TTL) are stored as `SHA-256` hashes in `"RefreshToken"`, delivered via `HttpOnly; SameSite=Lax; Path=/api/auth` cookies (and JSON body for non-cookie clients), rotated on every `/api/auth/refresh`, and revoke the entire `familyId` on replay (`401` + `TOKEN_REVOKED` audit record).
- [x] **Phone OTP Hardening:** 6-digit OTPs generated with `crypto.randomInt`, stored solely as `HMAC-SHA256` hashes (`5m` TTL), capped at 5 attempts, protected by a 60s resend cooldown and 5 requests/hour per phone quota in Redis. `MockOtpProvider` never logs OTPs in `production`; `Msg91OtpProvider` uses `MSG91_AUTH_KEY` + `MSG91_TEMPLATE_ID`.
- [x] **Admin Privilege Protection:** Self-registration via both email (`/api/auth/register`) and Phone OTP (`/api/auth/otp/verify`) rejects `ADMIN`.

## 3. Audit Trail, Observability & HTTP Hardening
- [x] **Immutable Audit Logging:** `"AuditLog"` captures `requestId` (`X-Request-Id`), `actorId`, `actorRole`, `action`, `entityType`, `entityId`, `metadata`, `ipAddress`, and `userAgent` across auth, produce, requirement, order, payment, and escrow transitions (`GET /api/admin/audit-logs`, `ADMIN`-only).
- [x] **Structured Logging & Redaction:** `pino` + `pino-http` redact `authorization`, `cookie`, `set-cookie`, `password`, `otp`, `token`, and `refreshToken`.
- [x] **Sentry PII Scrubbing:** `@sentry/node` strips `authorization`, `cookie`, `user.email`, and `user.ip_address` in `beforeSend`.
- [x] **HTTP Security Headers & Limits:** `helmet` (CSP, HSTS in prod, `noSniff`, `frameguard: deny`), Redis-backed rate limiting on `/api/auth/*`, `TRUST_PROXY` support, `1mb` JSON limit, malformed JSON `400` handler, Swagger docs disabled by default in `production`, and `POST /api/payments/:id/simulate` returning `403` in `production`.

## 4. Infrastructure, Backups & CI/CD
- [x] **RDS PITR & Encryption:** AWS Mumbai (`ap-south-1`) Terraform (`infra/terraform/`) provisions encrypted RDS PostgreSQL 16 with `backup_retention_period >= 7`, encrypted ElastiCache Redis 7 (`transit_encryption_enabled = true`), and public-blocked encrypted KYC S3 buckets.
- [x] **Automated CI Gate:** `.github/workflows/ci.yml` executes against real `postgis/postgis:16-3.4-alpine` and `redis:7-alpine` containers (`tsc --noEmit`, Vite/server builds, OpenAPI 3.1 validation, `prisma migrate deploy`, `npm run seed`, Vitest, and Playwright E2E).
