# Phase 5: Communication, Trust, Disputes & Admin Operations v2

Phase 5 adds real-time buyer–farmer–traveller communication, multi-channel notifications, verified reviews & moderation, financial dispute handling integrated into Phase 4's payout/refund engine, support ticketing, and the v2 Admin Operations Console.

---

## 1. Architecture & Components

### Real-Time Order Chat & Privacy Protection (`server/src/infra/socket.ts`, `server/src/modules/chat/`)
- **Socket.IO Transport**: Attached directly to the HTTP server in `server/src/index.ts`. Every WebSocket/polling handshake verifies the `HS256` access JWT and rejects suspended accounts (`ACCOUNT_SUSPENDED`).
- **Participant Room Isolation**: `join_order_room` validates order ownership (`buyerId`, `supplierId`, delegated FPO, or `ADMIN`). Counterparty phone numbers and `email` addresses are stripped from `GET /api/orders/:id`.
- **Automated PII Sanitizer (`piiSanitizer.ts`)**: `redactContactDetails()` masks 10–15 digit phone numbers (formatted or raw) and email addresses with `[contact hidden for privacy]` while ignoring order weights, dates, and prices. Redacted messages set `originalRedacted = true` and emit an immutable `CHAT_MESSAGE_FLAGGED` `AuditLog` entry.
- **Auto-Close Grace Period**: Order chat rooms remain writable during active fulfillment and for **48 hours** after terminal status (`DELIVERED`, `PICKED_UP`, `CANCELLED`, `NO_SHOW`), after which rooms automatically transition to `CLOSED` (read-only).
- **Masked Calling (`providers/`)**: `MockMaskedCallProvider` (default) and `ExotelMaskedCallProvider` (`VOICE_PROVIDER=exotel`) initiate bridge calls behind virtual numbers, rate-limited in Redis to **5 calls per order per hour**. Raw phone numbers are never returned to clients.

### Multi-Channel Notifications (`server/src/modules/notifications/`)
- **Providers**: Typed adapters for FCM (`FcmPushProvider` / `MockPushProvider`), SMS (`Msg91SmsProvider` / `MockSmsProvider`), WhatsApp (`WhatsAppBusinessProvider` / `MockWhatsAppProvider`), and Email (`SesEmailProvider` / `MockEmailProvider`).
- **Templates (`templates.ts`)**: EN (`en`), Hindi (`hi`), and Kannada (`kn`) localized copy mapped to each user's `preferredLanguage`.
- **BullMQ Dispatcher & Rural Fallback**: Every lifecycle event (`ORDER_CREATED`, `HANDOVER_CONFIRMED`, `PAYOUT_TRANSFERRED`, `PAYOUT_HELD`, `REFUND_PROCESSED`, `DISPUTE_OPENED`, `DISPUTE_RESOLVED`, `KYC_APPROVED`, chat, support) persists an `IN_APP` record + emits live Socket.IO notification, checks quiet hours and preferences (`GET/PUT /api/notifications/preferences`), and forces SMS fallback for `FARMER`/`FPO` accounts if push is unavailable or disabled.

### Verified Reviews, Ratings & Abuse Moderation (`server/src/modules/trust/`)
- Participants can rate each completed order (`DELIVERED` / `PICKED_UP`) once (`@@unique([orderId, reviewerId])`), transactionally recalculating `User.averageRating` and `User.ratingCount`.
- Users can file abuse reports against messages, reviews, orders, or users (`POST /api/reports`). Admins moderate abusive reviews (`PATCH /api/admin/reviews/:id/moderate`), which immediately updates the target's rating aggregates.

---

## 2. Support & Dispute Resolution Operations Runbook

### Standard Dispute Lifecycle & Financial Safety
1. **Dispute Opened (`POST /api/orders/:orderId/disputes`)**:
   - Generates sequential code `DSP-YYYY-NNNNN`.
   - Any `SCHEDULED` or `FAILED` `FarmerPayout` for that order is **atomically moved to `ON_HOLD`**.
   - Scheduled payout workers (`executePayoutTransfer`) refuse to release `ON_HOLD` payouts or payouts belonging to orders with active `OPEN`, `UNDER_REVIEW`, or `AWAITING_EVIDENCE` disputes (`PAYOUT_HELD_BY_DISPUTE`).
2. **Triage (`PATCH /api/admin/disputes/:id/assign`, `POST /api/admin/disputes/:id/notes`)**:
   - Operators inspect submitted evidence and order chat history.
   - Internal staff notes (`isInternal: true`) remain strictly hidden from Buyers, Farmers, and Travellers.
3. **Resolution & Settlement (`POST /api/admin/disputes/:id/resolve`)**:
   - **Full Refund (`RESOLVED_REFUND_FULL`)**:
     - If escrow was not yet released, settles locked escrow (`ESCROW_CANCELLED`) and issues refund + GST Credit Note.
     - If escrow was released into a held payout, processes full refund via `RefundService.executeDisputeResolutionRefundInTx`, updates `Payment` to `REFUNDED`, marks the held `FarmerPayout` as `REVERSED`, and issues a Credit Note.
   - **Partial Refund (`RESOLVED_REFUND_PARTIAL`)**:
     - Refunds agreed `refundAmountPaise` to Buyer, recalculates integer-paise commission & GST on remaining net gross (`payment.amount - totalRefunded`), updates `FarmerPayout` cleanly, and unholds the remaining payout (`SCHEDULED` or immediate transfer).
   - **Release Payout / Dismiss (`RESOLVED_PAYOUT_RELEASED` / `DISMISSED`)**:
     - Clears `ON_HOLD` status back to `SCHEDULED` (`PAYOUT_APPROVED`) and optionally executes the Route transfer immediately.
4. **Post-Resolution Verification**:
   - Click **Run Reconciliation Check** in `/admin/ops` (`POST /api/admin/reconciliation/run`) and confirm `status === "MATCHED"` and `discrepancyPaise === 0`.

### User Suspension & Reactivation Procedure
1. Review reported chat/review/order behavior in `/admin/ops` -> **Abuse & Reviews** tab.
2. Open **Users** tab, enter audit rationale (`>= 5` chars), and click **Suspend** (`PATCH /api/admin/users/:id/suspend`).
3. Suspension immediately revokes all active `RefreshToken` rows and causes JWT auth, `/auth/login`, `/auth/refresh`, and Socket.IO handshakes to fail with `403 ACCOUNT_SUSPENDED`.
4. After compliance resolution, click **Reactivate** (`PATCH /api/admin/users/:id/reactivate`) to restore login privileges.

---

## 3. Environment Variables for Live Providers

| Variable | Default (`Sandbox/Mock`) | Production Value |
| --- | --- | --- |
| `VOICE_PROVIDER` | `mock` | `exotel` (requires `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_VIRTUAL_NUMBER`) |
| `FCM_ENABLED` | `false` | `true` (requires `FCM_PROJECT_ID`, `FCM_SERVER_KEY`) |
| `SMS_PROVIDER` | `mock` | `msg91` (requires `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`) |
| `WHATSAPP_PROVIDER` | `mock` | `meta` (requires `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`) |
| `EMAIL_PROVIDER` | `mock` | `ses` (uses AWS IAM / `AWS_REGION`, `EMAIL_FROM`) |
