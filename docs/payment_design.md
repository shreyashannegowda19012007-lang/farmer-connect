# Payment Architecture Design (Updated Phase 4)

## 1. Domain Model & Integer Paise Invariants
All financial tables live in **PostgreSQL 16** using strict **integer paise** (`1 INR = 100 paise`) with zero floating-point currency math:
- `Payment`: tracks `amount` (integer paise), `grossAmountPaise`, `platformFeePaise`, `gstOnFeePaise`, `netFarmerPayoutPaise`, `refundedAmountPaise`, `provider` (`mock` | `razorpay`), `providerOrderId`, `providerPaymentId`, and partial unique active-payment index per order (`idx_payment_one_active_per_order`).
- `EscrowLedger`: append-only double-entry table (`ESCROW_LOCKED`, `ESCROW_RELEASED`, `ESCROW_CANCELLED`) with `@@unique([paymentId, entryType])`.
- `FarmerPayout`: enforces SQL `CHECK (grossAmountPaise > 0 AND platformFeePaise >= 0 AND gstOnFeePaise >= 0 AND netPayoutPaise >= 0 AND netPayoutPaise = grossAmountPaise - platformFeePaise - gstOnFeePaise)`.
- `Refund`: tracks `INITIATED`, `PROCESSING`, `PROCESSED`, `FAILED`, cancellation/no-show fees (`cancellationFeePaise`), and SQL `CHECK (amountPaise > 0 AND cancellationFeePaise >= 0)`.
- `GstInvoice` & `SettlementBatch`: sequential atomic numbers (`gst_invoice_seq`, `settlement_batch_seq`) and `@@unique([paymentId, invoiceType])`.

## 2. Pluggable Providers (`MockPaymentProvider` & `RazorpayRouteProvider`)
- `GET /api/payments/config` exposes the active mode (`SIMULATED` | `TEST_MODE` | `LIVE`), commission/GST basis points, and honest disclosure text without exposing secrets.
- `MockPaymentProvider`: deterministic offline/CI provider supporting real HMAC-SHA256 checkout & webhook verification, simulated Route transfers, and refunds.
- `RazorpayRouteProvider`: HTTPS REST integration for Razorpay Route (`rzp_test_*` Test Mode and Live Mode), linked account transfers (`on_hold` / release), refunds, and HMAC-SHA256 verification.
- `POST /api/payments/:id/simulate` is disabled (`403`) in `production` or when `PAYMENT_PROVIDER=razorpay` + `RAZORPAY_MODE=live`.

## 3. Tamper-Proof Webhook Ingestion & Replay Protection
- `POST /api/webhooks/razorpay` is mounted with `express.raw({ type: 'application/json' })` before `express.json()` so HMAC-SHA256 runs against the exact raw request `Buffer` via `crypto.timingSafeEqual`.
- Every event is persisted to `WebhookEvent` with unique `providerEventId`. Replay attempts return `200 { received: true, duplicate: true }` with zero mutation; tampered signatures return `401` and log `WEBHOOK_SIGNATURE_INVALID` to `AuditLog`.

## 4. Payouts, Unified Refunds & Daily Reconciliation
- `ESCROW_RELEASED` (after `DELIVERED` or `PICKED_UP`) schedules `FarmerPayout` and generates `COMMISSION_TAX_INVOICE`, dispatching transfers through BullMQ `payouts` queue (`exponential` backoff retries).
- `RefundService` handles free cancellation (`>= 2h`, 0 fee), late cancellation (`10%` fee), no-show (`25%` fee), and `ADMIN` dispute partial/full refunds with `SELECT ... FOR UPDATE` over-refund protection.
- `ReconciliationService` runs via BullMQ (`02:00 IST` daily + `POST /api/admin/reconciliation/run`), validating exact paise balance across `Payment`, `EscrowLedger`, `Refund`, and `FarmerPayout` and persisting `ReconciliationRun` (`MATCHED` / `DISCREPANCY_FOUND`).
