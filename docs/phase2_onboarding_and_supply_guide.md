# Phase 2: Supply Side — Farmer Onboarding, Rich Listings & FPO Sub-Accounts

This guide documents the Phase 2 architecture powering verified farmer onboarding, private KYC document workflows, rich produce listings with WebP photo optimization, FPO member delegation, multilingual support (`en` / `hi` / `kn`), and the Flutter Farmer App Beta.

## 1. Security & Privacy Architecture (Private KYC vs Public Media)

| Asset Class | Storage Bucket / Path | Visibility | Access Control |
| :--- | :--- | :--- | :--- |
| Produce Photos (`ProducePhoto`) | `S3_PUBLIC_BUCKET` / `uploads/public/produce/` | Public (`WebP`, 1200px + 320px thumbnail) | Magic-byte validation + max 5 photos/listing |
| KYC Documents (`KycDocument`) | `S3_PRIVATE_KYC_BUCKET` / `uploads/private-kyc/kyc/` | **Private only** (never public URL) | Short-lived HMAC-SHA256 / S3 Presigned URL (300s TTL), `Cache-Control: no-store`, Admin-only, logged in `AuditLog` (`KYC_DOCUMENT_VIEWED`) |

Full bank account numbers submitted during onboarding are reduced to `bankAccountLast4` before persistence and are never stored in plaintext or returned in API payloads or logs.

## 2. Pluggable Storage & KYC Providers

- **Storage (`server/src/infra/storage/`)**: Controlled via `STORAGE_PROVIDER=local|s3`. Local dev uses `server/uploads/public` and `server/uploads/private-kyc` (with HMAC-signed `/api/media/private/:token`); staging/production uses AWS S3 (`@aws-sdk/client-s3`) + CloudFront + S3 Presigned GET URLs.
- **KYC (`server/src/modules/farmers/providers/`)**: Controlled via `KYC_PROVIDER=sandbox|http`. Sandbox mode deterministically validates profile/farm/document completeness and simulates Digio/Karza/IDfy verification until live provider credentials (`KYC_API_KEY`, `KYC_API_BASE_URL`) are provisioned.
- **Publish Gate**: `REQUIRE_VERIFIED_FARMER_TO_PUBLISH=true` restricts `UNVERIFIED`/`PENDING`/`REJECTED` farmers to `DRAFT` produce listings; `false` allows `AVAILABLE` publication with UI trust badges showing KYC status.

## 3. FPO Sub-Accounts & Multi-Tenant Isolation

- An `FPO` user can onboard or link member farmers via `POST /api/fpo/members`.
- Delegated listings record both `supplierId` (member farmer) and `managedByFpoId` (managing FPO).
- Tenant boundaries prevent any FPO from viewing, modifying, uploading photos to, or advancing orders for another FPO's members (`403` / `404`).
- `GET /api/fpo/earnings` returns a read-only **SIMULATED** ledger and order total summary across the FPO's roster.

## 4. Flutter Farmer App Beta (`mobile/farmer_app/`)

Located at `mobile/farmer_app/`, the mobile client implements:
- Phone OTP & Email login with automatic JWT refresh rotation
- 4-step Onboarding & KYC upload flow (`OnboardingScreen`)
- Rich produce listing management (`ListingsScreen` with units, retail/bulk tiers, min/max order quantities, and pickup points)
- Supplier order dispatch timeline (`OrdersScreen`)
- Simulated earnings breakdown (`EarningsScreen`)
- Runtime language switching across **English (`en`)**, **Hindi (`hi`)**, and **Kannada (`kn`)** plus accessible voice-hint triggers (`VoiceHintButton`)
