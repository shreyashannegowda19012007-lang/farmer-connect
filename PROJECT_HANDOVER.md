# Project Handover Document

## 1. Project Purpose
**Farmer Connect** aims to dismantle agricultural supply-chain opacity by allowing Farmers and FPOs (aggregators) to match directly with commercial Buyers. It provides an ecosystem for demand discovery, trackable logistics, and simulated escrow-based settlement.

Currently, the project is a **functional prototype / simulation** built for demonstration and hackathon validation.

## 2. Implementation Status
The application is structurally complete across the core supply-chain workflows, with simulated financial and AI layers.

### Completed Functionality
- **Modular Architecture**: Modular React/Vite TypeScript frontend (`src/components/`, `src/components/views/`, `src/types/`) paired with an Express 5/Prisma backend.
- **Role-Based Security**: End-to-end JWT validation, `helmet` security headers, auth rate limiting, strict request type/UUID validation, and role-based access control (`FARMER`, `FPO`, `BUYER`, `ADMIN`).
- **Core State Machines**: `orders.ts` enforces role-guarded fulfillment transitions (`PENDING` → `CONFIRMED` → `PROCESSING` → `PICKUP` → `IN_TRANSIT` → `DELIVERED` / `CANCELLED`).
- **Data Integrity / Concurrency**: Order placement atomically deducts produce inventory and fulfills linked requirements inside `prisma.$transaction`, and cancellation restocks inventory, restores linked requirements, and settles/refunds payments and escrow.
- **Escrow Accounting**: An append-only double-entry style simulated ledger exists in `escrowService.ts`, using `@unique` idempotency keys and `(paymentId, entryType)` constraints to prevent duplicate locks, releases, or cancellation entries.
- **Automated Testing & CI**: 68 Vitest integration and unit tests across 8 files (`server/`) plus 5 exhaustive Playwright E2E browser suites (`e2e/`) verified in `.github/workflows/ci.yml`.

### Incomplete / Prototype Functionality
- **Financial APIs**: There is no Stripe or Razorpay integration. `payments.ts` and `mockPaymentProvider.ts` simulate payment intents and dev-only webhook outcomes.
- **AI Services**: UI views exist for "Computer Vision Quality", "Demand Forecast", "Price Intelligence", and "Assistant Chat", using deterministic/simulated frontend outputs.
- **PostgreSQL**: The application defaults to SQLite for zero-config local execution.

## 3. Important Architectural Decisions
- **Idempotency Keys**: Payment and escrow `POST` endpoints require a unique `idempotencyKey` string (`<= 100` chars) and validate mismatches (`409`) across orders and payments.
- **Centralized API Wrapper**: The frontend uses `src/lib/api.ts` to attach JWT tokens, handle `401` session expiration by clearing tokens and returning to Sign In, and surface backend error messages.
- **Escrow Gating**: Simulated funds can only be locked by the owning `BUYER` after `CAPTURED` payment, and can only be released by an `ADMIN` after the order reaches `DELIVERED`.

## 4. Where to Look First
- **Backend Entrypoint**: `server/src/index.ts` (Helmet, CORS, rate limiting, JSON validation, graceful shutdown)
- **Database Schema & Migrations**: `server/prisma/schema.prisma` and `server/prisma/migrations/`
- **Business Logic**: `server/src/routes/orders.ts`, `server/src/services/paymentService.ts`, `server/src/services/escrowService.ts`
- **Frontend Entry & Views**: `src/App.tsx`, `src/components/`, `src/components/views/`

## 5. Recommended Next Steps (For the Next Developer)
1. **PostgreSQL Migration**: Migrate `schema.prisma` to PostgreSQL (converting string status fields back to native `enum`s and using row-level locking where needed) for horizontal backend scaling.
2. **Real Payment Webhooks**: Replace `mockPaymentProvider.ts` and `POST /api/payments/:id/simulate` with signed Razorpay/Stripe webhooks.
3. **Real AI & Logistics Integrations**: Connect the prototype AI views and order tracking steps to ML services and carrier tracking webhooks.

## 6. Crucial Warning
**Features that MUST NOT be represented as real:**
Under no circumstances should the escrow ledger or payment gateway be represented as processing real fiat funds. The platform currently operates a closed-loop mock database simulation. Always disclose this to stakeholders.
