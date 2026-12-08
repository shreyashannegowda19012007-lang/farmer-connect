# Farmer Connect

Farmer Connect is a modular full-stack agricultural supply chain platform connecting local farmers and aggregators (FPOs) directly with commercial buyers and highway travellers, backed by **PostgreSQL 16 + PostGIS 3.4**, **Redis 7 + BullMQ**, **Phone OTP + Refresh Token Rotation**, **Razorpay Route / Simulated Payments & Settlements**, **Immutable Audit Logging**, and **OpenAPI 3.1**.

**Disclaimer**: When `PAYMENT_PROVIDER=mock` (or `RAZORPAY_MODE=test`), payments, escrow, matching, directions, and AI insights run in **Simulation / Sandbox Test Mode** (`GET /api/payments/config`). Live real-money settlement is enabled only when configured with production credentials (`PAYMENT_PROVIDER=razorpay`, `RAZORPAY_MODE=live`).

---

## Architecture & Key Features

- **Modular Monolith Backend (`server/src/`)**: NestJS-style domain modules (`auth`, `users`, `farmers`, `fpo`, `media`, `admin`, `produce`, `requirements`, `matches`, `orders`, `payments`, `escrow`, `webhooks`, `logistics`, `b2b`, `settlements`, `reconciliation`, `chat`, `notifications`, `trust`, `disputes`, `support`, `pilot`, `analytics`, `ai` (`quality`, `forecasting`, `ranking`, `assistant`, `recommendations`, `evaluation`), `scale`, `geo`, `trips`, `bookings`, `handover`, `audit`, `health`).
- **Scale & Multi-Corridor Expansion (Phase 8)**: Public & Admin multi-corridor expansion directory (`GET /api/corridors`, `POST /api/admin/pilot/corridors`), pluggable cost-optimized Maps providers (`MOCK`, `OSRM`, `OLA_MAPS`, `MAPBOX`, `GOOGLE`) with Redis caching & `MapsUsageLog` telemetry (`/admin/scale`), `prismaRead` read-replica routing & Monolith-Split Readiness Advisor, Production AWS Mumbai Terraform + FinOps Budgets (`infra/terraform/environments/production/`), HMAC-SHA256 verified Logistics Webhooks & PostGIS Live GPS tracking (`/api/orders/:id/shipment*`, `/api/webhooks/logistics/:provider`), B2B volume-tier bulk pricing & recurring Standing Orders on the shared `Produce` pool (`/b2b/contracts`), plus Corridor Picker & Logistics Dispatch in Web & Flutter apps.
- **Data, AI & Optimisation (Phase 7)**: Hosted Vision API + `sharp` heuristic fallback grading (`/api/ai/quality/assess`), statistical Holt-Linear price guidance & OLS seasonal demand forecasting synced continuously from completed orders (`/api/ai/price-guidance`, `/api/ai/demand-forecast`), 4-factor composite ranking across B2B matches & PostGIS corridors, PII-scrubbed role/order-scoped Chat Assistant (`/api/ai/assistant/chat`), Redis-cached Personalised Recommendations (`/api/recommendations/mine`), Event Funnel Analytics + BigQuery/Redshift NDJSON/CSV warehouse export (`/api/admin/analytics/*`), automated accuracy gate (`npm run ai:evaluate`), honest dynamic fallback/model badges, plus AI Insights & Assistant screens in Web and both Flutter apps.
- **NH275 Pilot Launch Readiness, Soft-Launch & DPDP Privacy (Phase 6)**: Real-time 6-target Pilot KPI & Unit Economics Command Center (`/admin/pilot`), daily 02:30 IST BullMQ snapshots & formula-safe CSV/JSON Ops Digest exports, Redis-cached corridor stages (`CLOSED_BETA`/`OPEN_CORRIDOR`/`PAUSED`) & Feature Flags, atomic closed-beta invite redemptions, funnel analytics (`/api/analytics/events`), DPDP Data Export + Account Deletion with `409` active-obligations guard (`/account/privacy` on web & both Flutter apps), Play/App Store release metadata, automated load testing (`npm run test:load`), and security gate (`npm run security:check`).
- **Communication, Trust & Admin Ops v2 (Phase 5)**: Socket.IO order-bound chat (`server/src/infra/socket.ts`) with automated phone/email PII masking (`CHAT_MESSAGE_FLAGGED`) & 48h post-terminal auto-close, pluggable Exotel/mock masked calling (`/api/orders/:id/masked-call`, max 5/hr), BullMQ multi-channel notifications (FCM, MSG91 SMS, Meta WhatsApp, SES Email in EN/HI/KN with rural SMS fallback), verified 1-5 star ratings & moderation (`/api/orders/:id/reviews`), abuse reporting (`/api/reports`), end-to-end Disputes wired into `ON_HOLD` payouts & `RefundService`, Support Ticketing (`/support`), and Admin Console v2 (`/admin/ops`) with instant user suspension lockout.
- **Payments, Escrow, GST & Daily Reconciliation (Phase 4)**: Integer-paise fee & GST calculator (`PLATFORM_COMMISSION_BPS`, `GST_ON_COMMISSION_BPS`), pluggable `PaymentProvider` (`MockPaymentProvider` / `RazorpayRouteProvider` Test & Live modes), raw-body HMAC-SHA256 webhooks (`/api/webhooks/razorpay`) with DB replay protection, scheduled Farmer Route payouts via BullMQ, unified free/late/no-show/dispute refunds, sequential GST tax invoices & receipts (`/api/invoices/*`), Settlement Batch CSV exports (`/admin/settlements`), and paise-exact daily reconciliation (`POST /api/admin/reconciliation/run`).
- **Traveller Route-Pickup Marketplace (Phase 3)**: Self-registered `TRAVELLER` accounts, Trip planning (`routeGeo` PostGIS `LINESTRING`), pluggable Directions provider (`mock` / `google`) with Redis detour cache, PostGIS route corridor produce search (`ST_DWithin`, `ST_LineLocatePoint`), Pickup Slots, Multi-Stop Cart with atomic Redis stock locks + BullMQ expiry sweeper, Booking Groups, dual-mode Order state machine (`ROUTE_PICKUP`: `RESERVED -> CONFIRMED -> READY_FOR_PICKUP -> PICKED_UP` / `NO_SHOW`), and encrypted/hashed 6-digit OTP + QR handover verification.
- **Farmer Onboarding, KYC & Media Security**: 4-step farmer onboarding (`/onboarding`), private KYC storage (`LocalStorageProvider` / AWS S3 + 300s signed URLs audited via `KYC_DOCUMENT_VIEWED`), sandbox KYC adapter (`SANDBOX` / HTTP Digio/Karza), Admin KYC Queue (`/admin/kyc`), and WebP-resized produce photo uploads (`sharp`, max 5/listing).
- **FPO Sub-Accounts & Rich Listings**: Multi-unit produce (`KG`, `QUINTAL`, `TONNE`, `CRATE`, etc.), Retail/Bulk tiers, min/max order bounds, availability windows, pickup points, and FPO member delegation (`/fpo/members`).
- **Multilingual Web & Flutter Mobile (`mobile/farmer_app/`, `mobile/traveller_app/`)**: English (`en`), Hindi (`hi`), and Kannada (`kn`) translations + low-literacy voice hints across the React SPA, the **Flutter Farmer App Beta** (listings, orders, OTP handover, KYC, simulated earnings), and the **Flutter Traveller App Beta** (trips, corridor search, cart TTL lock, OTP/QR pickup pass).
- **PostgreSQL 16 + PostGIS 3.4**: Native database enums, `CHECK` constraints, partial unique active-payment index, and `GIST` spatial indexes powering radius (`GET /api/produce/nearby`) and corridor (`POST /api/geo/corridor-search`, `GET /api/trips/:id/corridor-produce`) queries.
- **Hardened Auth**: Email + password (`bcrypt`, `HS256` `15m` access JWT) plus **Phone OTP** (`mock` sandbox / `MSG91` HTTP provider) and **30d rotating opaque refresh tokens** with family reuse detection.
- **Redis 7 + BullMQ**: Distributed auth rate-limiting, concurrency locks, health checks (`/api/health/ready`), notification stubs, and on-demand double-entry ledger reconciliation (`POST /api/admin/reconciliation/run`).
- **Observability & OpenAPI 3.1**: Structured `pino` JSON logging with token/OTP redaction, `X-Request-Id` tracing, `@sentry/node` PII-scrubbing integration, and Swagger UI at `/api/docs` (`/api/openapi.json`).
- **React + TypeScript SPA (`src/`)**: `react-router-dom` role-guarded routing, silent access-token refresh, Phone OTP login option, 6-parameter produce filtering, payment failure recovery, and mandatory prototype/simulation disclosures.

---

## Local Infrastructure & Setup

### 1. Prerequisites
- Node.js 20+ and npm
- Docker & Docker Compose (or local PostgreSQL 16 + PostGIS 3.4 & Redis 7)

### 2. Start PostgreSQL + PostGIS & Redis
```bash
docker compose up -d postgres redis
```
This initializes `farmer_connect`, `farmer_connect_test`, and `farmer_connect_e2e` with `postgis` and `uuid-ossp`.

### 3. Environment Configuration
Copy `.env.example` to `.env` in both the root directory and `server/`. See `server/.env.example` for `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `OTP_PROVIDER`, `SENTRY_DSN`, and `CORS_ORIGINS`.

### 4. Install, Migrate & Seed
```bash
npm install
cd server
npm install
npx prisma generate
npx prisma migrate deploy
npm run seed
```

### 5. Run Dev Servers
- Backend: `cd server && npm run dev` (`http://localhost:3001`, API docs at `http://localhost:3001/api/docs`)
- Frontend: `npm run dev` (`http://localhost:5173`)

### 6. Demo Accounts (`password123`)
- **Verified Farmer**: `farmer@demo.com` (`+919876543210`)
- **Corridor Verified Farmer**: `farmer-corridor@demo.com` (`+919876543217`)
- **Pending KYC Farmer**: `farmer-pending@demo.com` (`+919876543214`)
- **FPO Member Farmer**: `farmer-member@demo.com` (`+919876543216`)
- **FPO**: `fpo@demo.com` (`+919876543211`)
- **Buyer**: `buyer@demo.com` (`+919876543212`)
- **Highway Traveller**: `traveller@demo.com` (`+919876543215`)
- **Admin**: `admin@demo.com` (`+919876543213`)

---

## Verification, Testing & IaC

```bash
# Typecheck frontend & backend
npx tsc --noEmit && cd server && npx tsc --noEmit

# Build production artifacts
npm run build && cd server && npm run build

# Validate OpenAPI 3.1.0 spec
npm run openapi:validate

# Backend Vitest suite against PostgreSQL + PostGIS + Redis
cd server && npm test && npm run ai:evaluate && npm run security:check && npm run test:load

# Full Playwright browser E2E suite against compiled server + Vite preview
npm run test:e2e

# Flutter Apps Beta analysis & tests
cd mobile/farmer_app && flutter pub get && flutter analyze && flutter test
cd ../traveller_app && flutter pub get && flutter analyze && flutter test
```

- **CI/CD**: `.github/workflows/ci.yml` spins up `postgis/postgis:16-3.4-alpine` and `redis:7-alpine` to run typechecks, builds, OpenAPI validation, migrations, Vitest, Playwright E2E, plus matrix `flutter-test` jobs for both `mobile/farmer_app` and `mobile/traveller_app`. `.github/workflows/deploy-staging.yml` handles immutable ECR image push, Prisma migration task execution, and ECS Fargate API + Worker rollout.
- **Terraform (AWS Mumbai `ap-south-1`)**: See `infra/terraform/README.md` for VPC, Multi-AZ-ready RDS PostgreSQL 16 (PITR), encrypted ElastiCache Redis 7, S3/CloudFront, ECS Fargate, and CloudWatch alarms.
- **Documentation & Security Sign-off**: See `docs/deployment_and_cutover_runbook.md`, `docs/phase8_scale_and_expansion_guide.md`, `infra/terraform/FINOPS_AND_SCALING.md`, `docs/phase7_data_ai_and_optimisation_guide.md`, `docs/phase6_pilot_launch_playbook.md`, `docs/phase6_load_test_report.md`, `docs/phase6_security_signoff.md`, `docs/phase5_communication_trust_and_ops_guide.md`, `docs/phase4_payments_and_settlements_guide.md`, `docs/phase4_money_path_security_review.md`, `docs/phase3_traveller_and_booking_guide.md`, `docs/phase2_onboarding_and_supply_guide.md`, and `docs/phase1_security_checklist.md`.
