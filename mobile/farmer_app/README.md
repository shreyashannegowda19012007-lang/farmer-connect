# Farmer Connect — Flutter Farmer App Beta (`farmer_app`)

Layered Flutter client for Farmers and FPOs connecting directly to the Farmer Connect Express + PostgreSQL/PostGIS backend.

## Features (Phase 2 Beta)
- **Authentication**: Phone OTP login (`+91...`) + Email/Password login, JWT access + refresh token rotation.
- **4-Step Onboarding & KYC**: Farmer profile & masked payout details, GPS farm plot mapping, private KYC document upload, and status tracking (`UNVERIFIED`, `PENDING`, `VERIFIED`, `REJECTED`).
- **Rich Produce Listings**: Create, edit, and delete listings with units (`KG`, `QUINTAL`, `TONNE`, `CRATE`, `BUNCH`, etc.), Retail/Bulk tiers, min/max order quantities, harvest dates, pickup points, and photo uploads.
- **Orders & Dispatch**: View incoming orders and advance fulfillment (`PENDING` -> `CONFIRMED` -> `PROCESSING` -> `PICKUP` -> `IN_TRANSIT`).
- **Simulated Earnings**: Read-only order value & ledger summary clearly marked as simulated.
- **Multilingual UI & Voice Hints**: Instant switching across **English (`en`)**, **Hindi (`hi`)**, and **Kannada (`kn`)** with low-literacy accessible audio guidance controls.

## Running Locally

```bash
cd mobile/farmer_app
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3001/api
```

For web/desktop against local backend:
```bash
flutter run --dart-define=API_BASE_URL=http://localhost:3001/api
```

## Verification

```bash
flutter analyze
flutter test
```
