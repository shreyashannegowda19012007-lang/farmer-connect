# Phase 6 — Bengaluru–Mysuru (NH275) Pilot Launch Playbook

This playbook governs launch execution, soft-launch gating, daily operations, disaster recovery, and DPDP compliance for Farmer Connect's first corridor pilot (`BLR_MYS_NH275`, 140 km highway corridor covering Ramanagara, Channapatna, Maddur, Mandya, Srirangapatna, and Mysuru).

---

## 1. Launch Targets & 4-Week Exit Criteria

Tracked live on `/admin/pilot` (`GET /api/admin/pilot/kpis`) and persisted daily at **02:30 IST** via BullMQ (`pilot-metrics` queue -> `PilotDailyMetricSnapshot`):

| KPI | Launch Target | Measurement Definition |
| --- | --- | --- |
| Active Verified Farmers | **50–100** | `User.role IN ('FARMER','FPO')` & `verificationStatus = 'VERIFIED'` & active |
| Monthly Bookings | **1,000–2,000** | Rolling 30-day `Order` count |
| Pickup Completion Rate | **>= 85%** | `(PICKED_UP + DELIVERED) / (PICKED_UP + DELIVERED + NO_SHOW + Post-Confirm Cancelled)` |
| Payment Success Rate | **>= 95%** | `(CAPTURED + REFUNDED) / (CAPTURED + REFUNDED + FAILED)` |
| Payout Within SLA | **>= 98%** | `FarmerPayout` settled within `payoutSlaHours` (24h default) of `scheduledFor` |
| Verified App Rating | **>= 4.0 ★** | Mean non-hidden rating across verified completed orders |

**Exit Criteria (`fourWeekExitCriteriaMet`)**: Automatically evaluates `true` when 28 consecutive daily snapshots record `allTargetsMet = true`, unlocking adjacent highway corridors (e.g., Bengaluru–Hassan NH75).

---

## 2. Soft-Launch Rollout & Rollback SOP

Managed cleanly without redeployment via `AdminPilotView` (`/admin/pilot`) and Redis-cached `PilotConfigService`:

1. **Weeks 1–2 (`CLOSED_BETA`)**:
   - Switch corridor stage to `CLOSED_BETA` (`PATCH /api/admin/pilot/corridors/BLR_MYS_NH275`).
   - Only applicants holding valid, role-matched `BetaInviteCode`s (e.g. `NH275-FARMER-BETA`, `NH275-TRAVELLER-BETA`) can complete registration or OTP onboarding. Redemptions execute atomically inside PostgreSQL transactions (`enforceAndRedeemInviteInTx`).
2. **Weeks 3+ (`OPEN_CORRIDOR`)**:
   - Switch corridor stage to `OPEN_CORRIDOR` to open self-serve signup along NH275.
3. **Incident Rollback (`PAUSED` & Feature Flags)**:
   - Emergency pause: set stage to `PAUSED` -> halts new account creation immediately while keeping active pickup handovers, support, and settlements operational.
   - Granular feature flags (`enable_route_pickup`, `enable_masked_calling`, `enable_auto_payout_worker`, `closed_beta_invite_required`) invalidate Redis cache synchronously (`PATCH /api/admin/pilot/flags/:key`).

---

## 3. DPDP Compliance & Account Deletion Policy

- **Data Export**: Users download their structured JSON archive anytime via `/account/privacy` (Web) or AppBar Privacy icon -> Export (Flutter) (`GET /api/users/me/data-export`).
- **Account Deletion Lockout (`POST /api/users/me/delete-account`)**:
  - Blocked (`409 ACCOUNT_DELETION_BLOCKED`) while active/non-terminal orders, open disputes, or unsettled payouts remain.
  - When clear: immediately scrubs user PII, deletes private KYC objects from S3/local storage, revokes `RefreshToken`s and `DeviceToken`s, stamps `deletedAt`/`anonymizedAt`, and rejects any cached JWT or Socket.IO session with `401 ACCOUNT_DELETED`.
  - Financial `Order`, `Payment`, `EscrowLedger`, `GstInvoice`, and `AuditLog` rows remain anonymized for statutory compliance and zero paise drift (`ReconciliationService` = `MATCHED`).

---

## 4. Verification Artifacts

- Automated Load & Concurrency Proof: [Phase 6 Load Test Report](phase6_load_test_report.md)
- Production Security Gate & DR Sign-Off: [Phase 6 Security Sign-Off](phase6_security_signoff.md)
- Mobile Release Metadata: `mobile/farmer_app/store/` (`in.farmerconnect.farmer`), `mobile/traveller_app/store/` (`in.farmerconnect.traveller`)
