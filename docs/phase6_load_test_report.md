# Phase 6 Automated Load & Concurrency Test Report

- **Timestamp (UTC)**: 2026-12-07T17:51:35.668Z
- **Target**: `Compiled Express + PostGIS 16 + Redis 7 (dist/index.js)` (PostgreSQL 16 + PostGIS + Redis 7)

## Summary Results

| Scenario | Concurrency / Load | Measured Outcome | Status |
| --- | --- | --- | --- |
| 1. Corridor & Nearby Geo Burst | 100 concurrent HTTP requests | **0** 5xx errors · **p50 = 127.01 ms** · **p95 = 248.42 ms** (< 300 ms target) · **p99 = 251.97 ms** | PASS |
| 2. Flash-Sale Atomic Reservation | 25 Travellers racing for 20 kg (5 kg each) | Exact **4** `201 Created` · **21** `409 Conflict` (`INSUFFICIENT_INVENTORY`: 21) · **0** 5xx · **20 kg** reserved (zero oversell) | PASS |
| 3. Webhook Replay Concurrency Burst | 20 concurrent HMAC-signed `payment.captured` | **20** `200 OK` · **1** processed · **19** idempotent duplicates · **1** `EscrowLedger` · **1** `GstInvoice` | PASS |
| 4. Auth Rate-Limit & Health Isolation | 6 rapid burst OTP requests | **6/6** enforced `429` while `/api/health/ready` = `200` & `/api/auth/me` = `200` | PASS |
| Post-Load Financial Reconciliation | `POST /api/admin/reconciliation/run` | Status: **MATCHED** · Discrepancy: **0 paise** | PASS |

## Raw Telemetry JSON

```json
{
  "executedAt": "2026-12-07T17:51:35.668Z",
  "target": "Compiled Express + PostGIS 16 + Redis 7 (dist/index.js)",
  "scenario1GeoBurst": {
    "requests": 100,
    "status200Count": 100,
    "errors5xx": 0,
    "p50Ms": 127.01,
    "p95Ms": 248.42,
    "p99Ms": 251.97
  },
  "scenario2FlashSaleContention": {
    "concurrentTravellers": 25,
    "availableStockKg": 20,
    "reserved201Count": 4,
    "rejected409Count": 21,
    "insufficientInventoryCount": 21,
    "errors5xx": 0,
    "dbActiveReservedKg": 20
  },
  "scenario3WebhookReplayBurst": {
    "concurrentSignedRequests": 20,
    "status200Count": 20,
    "processedCount": 1,
    "duplicateIdempotentCount": 19,
    "webhookRowsCreated": 1,
    "escrowEntriesCreated": 1,
    "gstInvoicesCreated": 1
  },
  "scenario4RateLimitResilience": {
    "initialOtpStatus": 200,
    "rateLimited429Count": 6,
    "healthReadyStatus": 200,
    "authMeStatus": 200
  },
  "postLoadReconciliation": {
    "status": "MATCHED",
    "balanced": true,
    "discrepancyPaise": 0
  }
}
```
