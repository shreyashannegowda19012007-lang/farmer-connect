# Phase 4 — Payments, Escrow, GST Invoicing & Settlements Guide

Phase 4 delivers a production-hardened financial money path built with exact integer-paise arithmetic on PostgreSQL 16, Redis 7, and BullMQ.

---

## 1. Environment Configuration
| Variable | Default | Description |
|---|---|---|
| `PAYMENT_PROVIDER` | `mock` | Gateway adapter (`mock` or `razorpay`) |
| `RAZORPAY_MODE` | `test` | Gateway mode (`test` or `live`) |
| `RAZORPAY_KEY_ID` | `""` | Razorpay Key ID (`rzp_test_...` / `rzp_live_...`) |
| `RAZORPAY_KEY_SECRET` | `""` | Secret key (never exposed to clients or logs) |
| `RAZORPAY_WEBHOOK_SECRET` | `""` | HMAC-SHA256 webhook verification secret |
| `PLATFORM_COMMISSION_BPS` | `500` | 5.00% platform facilitation fee |
| `GST_ON_COMMISSION_BPS` | `1800` | 18.00% GST on commission (9% CGST + 9% SGST intra-state or 18% IGST inter-state) |
| `LATE_CANCEL_FEE_BPS` | `1000` | 10.00% fee if traveller cancels `< 2h` before slot |
| `NO_SHOW_FEE_BPS` | `2500` | 25.00% fee retained when order marked `NO_SHOW` |
| `PLATFORM_LEGAL_NAME` | `Farmer Connect Agritech Pvt Ltd` | Tax invoice issuer |
| `PLATFORM_GSTIN` | `29AABCF1234K1Z5` | Platform GSTIN on invoices |

---

## 2. Core Financial Flows
1. **Checkout & Capture**:
   - Client calls `POST /api/payments` (`{ orderId, idempotencyKey }`). Server computes exact integer `grossAmountPaise`, commission, GST, and `netFarmerPayoutPaise`, never trusting client amounts or currencies.
   - Buyer/Traveller completes via Razorpay Checkout signature verification (`POST /api/payments/:id/verify`), `payment.captured` webhook (`POST /api/webhooks/razorpay`), or dev/test simulation (`POST /api/payments/:id/simulate`).
   - Capture generates an exempt agricultural `BUYER_RECEIPT` in `GstInvoice`.
2. **Escrow Release & Scheduled Farmer Payout**:
   - After order reaches `DELIVERED` (B2B) or `PICKED_UP` (Route Pickup), Admin calls `POST /api/escrow/release`.
   - Deducts any prior partial dispute `refundedAmountPaise`, records `ESCROW_RELEASED`, creates `FarmerPayout` (`SCHEDULED` -> BullMQ `payouts` -> `TRANSFERRED`), and generates `COMMISSION_TAX_INVOICE` (SAC `998599`).
3. **Settlement Batches & Exports**:
   - `POST /api/admin/settlements/generate` groups unbatched `SCHEDULED`/`PROCESSING`/`TRANSFERRED` payouts into a `SettlementBatch` (`SB-YYYYMM-XXXX`).
   - `GET /api/admin/settlements/:id/export?format=csv` exports formula-safe RFC-4180 CSV reports.
4. **Daily Reconciliation**:
   - Scheduled daily (`02:00 IST` via BullMQ `upsertJobScheduler`) and runnable manually at `POST /api/admin/reconciliation/run`.
   - Verifies exact paise totals across active/captured/refunded payments, double-entry escrow ledger, refunds, and payouts, persisting immutable `ReconciliationRun` audit records.
