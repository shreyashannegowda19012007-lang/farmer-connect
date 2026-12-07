# Android Release Configuration — Farmer Connect (Farmer App)

- **Application ID**: `in.farmerconnect.farmer`
- **Target SDK / Min SDK**: Android 15 (API 35) / Android 7.0 (API 24)
- **Signing Setup**: Copy `android/key.properties.example` to `android/key.properties` (never commit real `.jks` or passwords)
- **Flavor Defines (`--dart-define`)**:
  - Staging: `--dart-define=APP_ENV=staging --dart-define=API_BASE_URL=https://staging-api.farmerconnect.in/api`
  - Production: `--dart-define=APP_ENV=prod --dart-define=API_BASE_URL=https://api.farmerconnect.in/api`
- **Permissions**:
  - `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` (Pickup point pin on Bengaluru–Mysuru NH275 corridor)
  - `CAMERA` & `READ_MEDIA_IMAGES` (Produce photos & QR handover verification)
  - `POST_NOTIFICATIONS` (Order reservations, payout releases, dispute alerts)
- **Google Play Data Safety Form**:
  - Phone number, name, KYC documents (Aadhaar/PAN encrypted at rest, deleted on user erasure)
  - In-app account deletion implemented via `PrivacyAccountScreen` -> `POST /api/users/me/delete-account`
