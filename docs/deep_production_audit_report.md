# Deep Production Readiness Audit Report — Farmer Connect

**Audit Scope:** `server/`, `src/`, `mobile/farmer_app/`, `mobile/traveller_app/`, `infra/terraform/`, `.github/workflows/`  
**Focus:** Multi-instance horizontal scaling, ACID financial & inventory concurrency, security & PII isolation, live-vendor timeout/error contracts, and mobile offline resilience.

---

## Summary Matrix

| Severity | Found | Fixed in Code | Documented / Operational |
| --- | ---: | ---: | ---: |
| **Critical** | 4 | 4 | 0 |
| **High** | 7 | 7 | 0 |
| **Medium** | 4 | 3 | 1 |
| **Low** | 2 | 0 | 2 |

---

## Critical Findings

### C-1: Socket.IO Lacked Redis Pub/Sub Adapter Across Multiple ECS Containers
- **Location:** `server/src/infra/socket.ts:39-48`
- **Root Cause:** `SocketIOServer` used the default in-memory adapter. In multi-task ECS Fargate (`api_min_capacity = 2`, `api_max_capacity = 12`), chat messages (`emitToOrderRoom`) and live GPS pings (`shipment:location_updated`) emitted on Container A never reached clients connected to Container B.
- **Fix Status:** **Fixed.** Installed `@socket.io/redis-adapter`, wired dedicated `ioredis` pub/sub clients inside `initSocketServer` when Redis is enabled (`NODE_ENV !== 'test'`), and closed both clients cleanly in `closeSocketServer()`.

### C-2: Race Conditions & Terminal State Resurrection Across Payment Verify, Escrow & Webhooks
- **Locations:**
  - `server/src/modules/payments/payments.service.ts:36, 173-262, 291-373`
  - `server/src/modules/webhooks/webhooks.service.ts:171-371`
  - `server/src/modules/escrow/escrow.service.ts:52-136, 203-256`
- **Root Cause:**
  1. `verifyCheckoutPayment`, `simulatePaymentResult`, `lockFunds`, `releaseFunds`, and webhook handlers read `Payment` without PostgreSQL `SELECT ... FOR UPDATE` inside `tx`, allowing concurrent transactions under `READ COMMITTED` to race on escrow locking or payment updates.
  2. `handlePaymentCapturedInTx` only checked `order.status === CANCELLED`, allowing a delayed `payment.captured` webhook to overwrite a `REFUNDED` payment or `NO_SHOW` order back to `CAPTURED` and insert phantom `ESCROW_LOCKED` rows.
  3. `handleRefundEventInTx` marked `Refund` as `FAILED` on `refund.failed` without decrementing `Payment.refundedAmountPaise`, causing reconciliation discrepancies.
  4. `createPayment` ignored `null` returned from Redis `acquireLock`.
- **Fix Status:** **Fixed.** Added `SELECT ... FOR UPDATE` on `Payment` rows across all checkout, escrow, and webhook transactions; added terminal guards (`REFUNDED`/`CANCELLED` payment and `CANCELLED`/`NO_SHOW` order) in `handlePaymentCapturedInTx`; adjusted `Payment.refundedAmountPaise` & status cleanly on `refund.failed`; enforced `acquireLockWithWait` returning non-null in `createPayment`. Verified with regression tests in `server/test-audit-fixes.test.ts`.

### C-3: Concurrent Stock Double-Restoration & Missing Row Locks on Orders, Handover, Sweeper & Standing Orders
- **Locations:**
  - `server/src/modules/orders/orders.service.ts:128-176, 269-377`
  - `server/src/modules/handover/handover.service.ts:225-275, 347-376`
  - `server/src/modules/bookings/bookings.service.ts:676-726`
  - `server/src/modules/b2b/standingOrders.service.ts:240-262`
- **Root Cause:**
  1. `ordersService.updateStatus(CANCELLED)`, `handoverService.markNoShow`, and `bookingsService.sweepExpiredReservations` did not lock `Order` (`FOR UPDATE`) before checking status and restoring `Produce.quantity` / `PickupSlot.bookedCount`, permitting concurrent requests to double-increment stock.
  2. `ordersService.createOrder` did not lock `Requirement` (`FOR UPDATE`) and ignored `null` Redis stock lock tokens.
  3. `handoverService.confirmHandover` incremented `attempts` non-atomically (`rec.attempts + 1`) outside a row lock.
  4. `standingOrdersService.executeCycle` did not lock `B2bStandingOrder` (`FOR UPDATE`) or check `nextRunAt` inside `tx`, risking duplicate cycle execution across multiple BullMQ worker containers.
- **Fix Status:** **Fixed.** Standardized canonical locking (`Order` -> `Produce` -> `PickupSlot`/`Requirement`, and `B2bStandingOrder` -> `Produce`), enforced Redis lock acquisition failures (`CONCURRENT_LOCK_BUSY`), locked `Order` & `HandoverRecord` inside handover/no-show transactions, and switched OTP failed attempts to atomic `{ increment: 1 }`.

### C-4: In-Flight Payout (`PROCESSING`) vs Dispute Refund Clobbering
- **Locations:**
  - `server/src/modules/settlements/refund.service.ts:223-227, 379-382`
  - `server/src/modules/settlements/payout.service.ts:236-247, 298-307`
- **Root Cause:** `RefundService` only blocked refunds when `FarmerPayout.status === TRANSFERRED`, allowing a dispute refund to reverse/modify a payout that was actively `PROCESSING` mid-transfer, after which `executePayoutTransfer` could overwrite it back to `TRANSFERRED`. In addition, `dispatchScheduledPayout` both enqueued to BullMQ and immediately invoked `executePayoutTransfer` inline.
- **Fix Status:** **Fixed.** `RefundService` now rejects refunds when `FarmerPayout` is `PROCESSING` or `TRANSFERRED`; `executePayoutTransfer` conditionally finalizes only rows still in `PROCESSING`; `dispatchScheduledPayout` enqueues cleanly without redundant inline execution when workers are active in non-mock mode.

---

## High Findings

### H-1: Unbounded Memory Growth (OOM DoS) in `latencyTrackerMiddleware`
- **Location:** `server/src/infra/middleware/latencyTracker.ts:19-48`
- **Root Cause:** Unrecognized `/api/<arbitrary>` 404 probe paths created unbounded keys in `domainSamples` Map.
- **Fix Status:** **Fixed.** Restricted tracked domain keys to `ALLOWED_DOMAINS` and mapped unknown paths to `'other'`. Verified by regression test in `server/test-audit-fixes.test.ts`.

### H-2: Unbounded BullMQ Job Retention in Redis
- **Location:** `server/src/infra/queues/index.ts:116-149`
- **Root Cause:** Queue instances omitted `defaultJobOptions` retention limits, causing completed/failed repeatable cron jobs (`pilot-metrics`, `standing-orders`, `reconciliation`, `ai-jobs`) to grow indefinitely in ElastiCache Redis.
- **Fix Status:** **Fixed.** Configured `defaultJobOptions: { removeOnComplete: { count: 500, age: 86_400 }, removeOnFail: { count: 1000, age: 604_800 } }` across all 7 BullMQ queues.

### H-3: Read-Replica Prisma Client Not Disconnected on Shutdown
- **Locations:** `server/src/infra/prisma.ts:13-20`, `server/src/index.ts:22-31`
- **Root Cause:** Graceful shutdown only called `prisma.$disconnect()`, leaving `prismaRead` connections open when `DATABASE_READ_REPLICA_URL` was configured, with no shutdown timeout guard.
- **Fix Status:** **Fixed.** Added `disconnectPrisma()` closing both `prisma` and `prismaRead` (when distinct) and wired a 10-second `.unref()` force-exit safeguard in `server/src/index.ts`.

### H-4: Counterparty `email` PII Exposure on Payment & Escrow Endpoints
- **Locations:** `server/src/modules/payments/payments.routes.ts:61`, `server/src/modules/escrow/escrow.routes.ts:83-84, 107-108`
- **Root Cause:** `GET /api/payments`, `GET /api/escrow`, and `GET /api/escrow/:id` selected counterparty `email: true`.
- **Fix Status:** **Fixed.** Removed `email` from non-admin counterparty projections. Verified by regression test in `server/test-audit-fixes.test.ts`.

### H-5: Missing HTTP Timeouts on Live Vendor Integrations & Stubbed `SesEmailProvider`
- **Locations:**
  - `server/src/modules/auth/providers/otpProvider.ts:36`
  - `server/src/modules/farmers/providers/externalKycProvider.ts:20-56`
  - `server/src/modules/chat/providers/exotelMaskedCallProvider.ts:23`
  - `server/src/modules/notifications/providers/liveChannelProviders.ts:27-167`
- **Root Cause:** Live `fetch` calls to MSG91, External KYC, Exotel, FCM, and Meta WhatsApp lacked `AbortSignal.timeout`, risking hung sockets; `ExternalKycProvider.getVerificationStatus` omitted `encodeURIComponent(providerRef)`; `SesEmailProvider` returned fake `SENT` status without sending email.
- **Fix Status:** **Fixed.** Added `AbortSignal.timeout(8000)` / `10000`, URI-encoded `providerRef`, and updated `SesEmailProvider` to return explicit `FAILED` status (`AWS SES SDK client not yet configured`) instead of silently faking delivery.

### H-6: Missing React Top-Level `ErrorBoundary`
- **Locations:** `src/main.tsx`, `src/components/ErrorBoundary.tsx`
- **Root Cause:** Unhandled render exceptions in SPA components caused a blank white screen with no recovery button.
- **Fix Status:** **Fixed.** Created `src/components/ErrorBoundary.tsx` and wrapped the root application tree in `src/main.tsx`.

### H-7: Flutter Concurrent `401` Refresh-Token Reuse Race & Missing Offline Order / Pickup Pass Caching
- **Locations:**
  - `mobile/farmer_app/lib/core/api_client.dart`, `token_storage.dart`, `orders_repository.dart`, `orders_screen.dart`
  - `mobile/traveller_app/lib/core/api_client.dart`, `token_storage.dart`, `bookings_repository.dart`, `bookings_handover_screen.dart`
- **Root Cause:** Parallel `401` responses triggered simultaneous `/auth/refresh` calls using the same single-use rotating refresh token, tripping server reuse detection and logging users out. `farmer_app` lacked HTTP timeouts, neither app classified offline errors cleanly, and neither cached active orders / Pickup Pass OTP/QR locally for low-signal highway handovers.
- **Fix Status:** **Fixed.** Added shared `_refreshFuture` deduplication, 15-second timeouts, `isOffline` error classification, encrypted local caching of orders & handover passes (`OTP` + `qrToken`), and offline recovery banners + Retry actions. Verified with new unit & widget tests in both apps.

---

## Medium & Low Findings

- **[Medium — Fixed] Socket.IO Query-String JWT Extraction (`server/src/infra/socket.ts:32-35`):** Removed `socket.handshake.query?.token` fallback so JWTs are never accepted in URL query parameters logged by proxies/ALB.
- **[Medium — Fixed] Vision Prompt Input Sanitization (`server/src/modules/ai/quality/quality.providers.ts:156`):** Sanitized and length-bounded `cropHint` (`40` chars alphanumeric/space/hyphen) before LLM prompt interpolation.
- **[Medium — Fixed] Integer Paise Helper Consistency (`server/src/modules/bookings/bookings.service.ts:124, 509`):** Replaced inline `Math.round(qty * price * 100)` with `calculateOrderGrossPaise()`.
- **[Medium — Documented] Vendor Sandbox Adapters & Terraform Replica Secret Wiring:** `ExternalLogisticsProvider` (Porter/Delhivery/Shadowfax REST dispatch) and `SesEmailProvider` require vendor-specific SDK/payload wiring before live cutover (see `docs/deployment_and_cutover_runbook.md`), and production ECS tasks must inject `DATABASE_READ_REPLICA_URL` via Secrets Manager alongside `DATABASE_URL`.
- **[Low — Documented] Node-Local Latency Window (`server/src/infra/middleware/latencyTracker.ts`):** `getModuleLatencyStats()` tracks a 200-sample sliding window per container instance; fleet-wide aggregation relies on CloudWatch ALB/ECS metrics.
- **[Low — Documented] Checkout Bulk Discount Scope:** `Order.create` / `B2bStandingOrder` apply `bulkDiscountTiers` for `B2B_DELIVERY`, whereas Traveller `ROUTE_PICKUP` checkout uses `Produce.expectedPrice` directly.
