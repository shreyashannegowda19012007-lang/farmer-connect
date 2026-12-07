# Farmer Connect — Flutter Traveller App Beta (`traveller_app`)

Phase 3 Flutter client for Highway Travellers performing farm-to-car route-pickup bookings along PostGIS corridors.

## Features
- **Auth & Profile**: Phone OTP login/signup + Email login (`traveller@demo.com`), Dio JWT access + automatic `/auth/refresh` interceptor, `flutter_secure_storage`, vehicle profile (`TWO_WHEELER` to `VAN`).
- **Trips & Corridor Search**: Create trips with NH275/NH48 presets, inspect cached distance/ETA/detour minutes along farm pickup points, and pick active `PickupSlot` windows.
- **Cart & Atomic Stock Reservation**: Multi-item cart with live 15-minute reservation lock countdown, checkout (`RESERVED`), and simulated payment + escrow lock disclosure.
- **Bookings & Handover Pass**: Displays 6-digit OTP and scannable QR code (`qr_flutter`) for farm handover (`PICKED_UP`), plus free vs. late cancellation policy.
- **Multilingual (`en`, `hi`, `kn`)** + accessible `VoiceHintButton`.

## Verification

```bash
cd mobile/traveller_app
flutter pub get
flutter analyze
flutter test
```
