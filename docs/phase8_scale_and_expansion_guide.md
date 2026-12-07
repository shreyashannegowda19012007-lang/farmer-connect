# Phase 8 — Scale & Expansion Guide

Phase 8 completes the Farmer Connect master plan, transforming the single-corridor marketplace into a multi-corridor, FinOps-governed platform serving both Route-Pickup Travellers and Wholesale B2B Buyers on one shared atomic supply pool.

---

## 1. Multi-Corridor & Multi-City Expansion
- **Public Directory (`GET /api/corridors`)**: Cached with `Cache-Control` + `ETag` (`304 Not Modified`), listing active highway corridors (`BLR_MYS_NH275`, `BLR_TMK_NH48`, `PUN_MUM_EXP`, and newly launched expansion corridors) with live active listing counts.
- **Admin Launch (`POST /api/admin/pilot/corridors`) & Cross-Corridor KPIs (`GET /api/admin/pilot/kpis?corridorCode=ALL`)**: Launch new highway corridors without redeploys and compare corridor performance across regions.
- **Corridor Filters**: Supported via `?corridorCode=...` on `GET /api/produce` and `GET /api/trips/mine`.

---

## 2. Pluggable Cost-Optimized Maps & Cache Telemetry
- **Providers (`server/src/modules/trips/providers/`)**:
  - `MockCorridorDirectionsProvider` (`₹0/req` simulation)
  - `OsrmDirectionsProvider` (`₹0/req` self-hosted compute-only OSRM)
  - `OlaMapsDirectionsProvider` (~`₹0.02/req` uncached)
  - `MapboxDirectionsProvider` (~`₹0.04/req` uncached)
  - `GoogleMapsDirectionsProvider` (~`₹0.42/req` uncached)
- All external routing providers enforce a strict `5s` `AbortSignal.timeout(5000)` and automatically fail over to deterministic corridor simulation when keys/URLs are unset or unreachable.
- Every route and detour lookup logs a `MapsUsageLog` entry tracking `cacheHit`, `latencyMs`, and `estimatedCostPaise`, surfaced alongside a dynamic runtime switcher in `/admin/scale` (`PATCH /api/admin/scale/maps-provider`).

---

## 3. Read-Replica Routing, Split Advisor & Production Terraform
- **`prismaRead` (`server/src/infra/prisma.ts`)**: Routes heavy read-only workloads (`analyticsDashboard.service.ts`, `forecasting.service.ts`, `pilotConfigService.listPublicCorridors`, `pilotKpi.service.ts`, `produce.service.listAvailable`, `scale.service.ts`) through `DATABASE_READ_REPLICA_URL` when configured, falling back transparently to primary `prisma`.
- **Readiness & Split Advisor (`GET /api/admin/scale/readiness`)**: Inspects DB routing mode, Redis memory & hit rate %, 7 BullMQ queue depths, per-module `p95` request latencies, and flags `RECOMMEND_EXTRACT` only when a module crosses `p95 > 250ms` or `queueDepth > 100`.
- **Terraform (`infra/terraform/environments/production/` & `FINOPS_AND_SCALING.md`)**: Configures Multi-AZ RDS PostgreSQL 16 + Read Replica, ECS Fargate target-tracking autoscaling (`2..12` API tasks, `2..6` BullMQ worker tasks), Multi-AZ ElastiCache Redis replication group, AWS Budgets (50%/80%/100%), and Cost Allocation Tags.

---

## 4. Logistics Partner Webhooks & Live GPS Tracking
- **Pluggable Adapters (`server/src/modules/logistics/`)**: Supports `MOCK`, `PORTER`, `DELHIVERY`, and `SHADOWFAX` with deterministic sandbox simulation locally.
- **Security**: `POST /api/webhooks/logistics/:provider` is mounted before `express.json()` under `express.raw()`, verifies HMAC-SHA256 (`X-Logistics-Signature`) with `crypto.timingSafeEqual` (auditing invalid attempts as `SHIPMENT_WEBHOOK_INVALID`), and deduplicates `LogisticsWebhookEvent.providerEventId`.
- **GPS Validation & Socket.IO**: Coordinates are validated (`-90..90`, `-180..180`), synced to PostGIS `currentGeo` (`GIST`), accessible strictly to the order Buyer, Supplier/FPO, or Admin, and streamed via `shipment:location_updated` to Socket.IO room `order:<orderId>`.

---

## 5. B2B Bulk Volume Pricing & Recurring Standing Orders
- **Integer-Paise Volume Tiers (`resolveBulkDiscountPricing`)**: Applies `Produce.bulkDiscountTiers` cleanly in exact integer paise so `Payment`, `EscrowLedger`, `FarmerPayout`, `GstInvoice`, and `ReconciliationService` preserve `discrepancyPaise === 0`.
- **Standing Orders on Shared Supply (`/api/b2b/standing-orders*` & hourly BullMQ worker)**: Uses distributed Redis locks + PostgreSQL `SELECT ... FOR UPDATE` on the exact same `Produce` rows used by Traveller route reservations—preventing cross-channel overselling.
