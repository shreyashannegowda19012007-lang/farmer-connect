# Android Release Configuration — Farmer Connect (Traveller App)

- **Application ID**: `in.farmerconnect.traveller`
- **Target SDK / Min SDK**: Android 15 (API 35) / Android 7.0 (API 24)
- **Signing Setup**: Copy `android/key.properties.example` to `android/key.properties` (never commit `.jks` or secrets)
- **Flavor Defines (`--dart-define`)**:
  - Staging: `--dart-define=APP_ENV=staging --dart-define=API_BASE_URL=https://staging-api.farmerconnect.in/api`
  - Production: `--dart-define=APP_ENV=prod --dart-define=API_BASE_URL=https://api.farmerconnect.in/api`
- **Permissions**:
  - `ACCESS_FINE_LOCATION` (Route corridor discovery along NH275)
  - `CAMERA` (Optional future QR scanning / support attachments)
  - `POST_NOTIFICATIONS` (Pickup ready alerts, chat messages, refund status)
- **Play Data Safety & Account Deletion**:
  - In-app export & deletion via `PrivacyAccountScreen` -> `POST /api/users/me/delete-account`.
