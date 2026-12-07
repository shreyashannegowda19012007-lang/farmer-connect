# Phase 3 — Demand Side: Traveller Experience & Route-Pickup Booking Guide

Phase 3 extends Farmer Connect with the **Highway Traveller Route-Pickup Marketplace** on top of PostgreSQL 16 + PostGIS 3.4, Redis 7 + BullMQ, and the simulated payment/escrow ledger.

---

## 1. Key Capabilities

1. **Traveller Profile & Planned Highway Trips (`server/src/modules/trips/`)**
   - Role `TRAVELLER` self-registers via `/api/auth/register` or `/api/auth/otp/verify` (or logs in with seeded `traveller@demo.com` / `+919876543215`).
   - `/api/travellers/me/profile` stores default vehicle (`TWO_WHEELER`, `HATCHBACK`, `SEDAN`, `SUV`, `VAN`, `OTHER`), vehicle registration, and emergency contact.
   - `/api/trips` stores planned trips and syncs PostGIS `LINESTRING` geometry in `Trip.routeGeo` (indexed with `GIST`).

2. **Directions Provider Abstraction & PostGIS Corridor Search (`server/src/modules/trips/providers/`, `server/src/modules/geo/`)**
   - `MAPS_PROVIDER=mock` (default local/CI) uses `MockCorridorDirectionsProvider` — clearly disclosed as simulated directions/detour calculations without paid API credentials.
   - `MAPS_PROVIDER=google` switches to `GoogleMapsDirectionsProvider` (`GOOGLE_MAPS_API_KEY`) for real Directions polyline & Distance Matrix detours.
   - Routes and waypoint detours are cached in Redis (`ROUTE_CACHE_TTL_SECONDS`).
   - `GET /api/trips/:id/corridor-produce` and `POST /api/geo/corridor-search` use `ST_DWithin` and `ST_LineLocatePoint` while subtracting unconverted, unexpired `StockReservation` quantities so travellers never see phantom stock.

3. **Pickup Slots, Multi-Item Cart & Atomic Redis Locks (`server/src/modules/bookings/`)**
   - Farmers/FPOs manage time windows on `/api/produce/:produceId/slots`.
   - `/api/cart/items` prepares multi-stop route items with optional pickup slots and trip references.
   - `/api/cart/reserve` acquires sorted Redis locks (`acquireLockWithWait` on `produce-stock:{id}` to prevent deadlocks) plus PostgreSQL `SELECT ... FOR UPDATE` row locks to create `StockReservation` holds with TTL (`RESERVATION_TTL_MINUTES`, default 15 min) and BullMQ expiration jobs.
   - `/api/bookings/checkout` creates a `BookingGroup` and per-farmer `ROUTE_PICKUP` `Order` rows in `RESERVED` state, converting stock reservations and incrementing `PickupSlot.bookedCount`.
   - BullMQ recurring sweep + `POST /api/admin/reservations/sweep` release expired unclaimed holds cleanly.

4. **Dual-Mode Order Lifecycle, OTP/QR Handovers & Cancellation Rules (`server/src/modules/handover/`, `server/src/modules/orders/`)**
   - `B2B_DELIVERY` flow remains 100% unchanged: `PENDING -> CONFIRMED -> PROCESSING -> PICKUP -> IN_TRANSIT -> DELIVERED`.
   - `ROUTE_PICKUP` flow: `RESERVED -> CONFIRMED` (auto-confirmed on Escrow Lock) `-> READY_FOR_PICKUP -> PICKED_UP` (only after OTP/QR verification) or `NO_SHOW` / `CANCELLED`.
   - Handover OTPs are stored hashed (HMAC-SHA256) and encrypted at rest (AES-256-GCM) alongside unique `qrToken` values; invalid guesses lock after max attempts.
   - Cancellations (`>= 2h` before window start: 0 fee; `< 2h` inside window: 10% simulated late cancellation fee; `NO_SHOW`: 20% fee) restock still-fresh produce, decrement `PickupSlot.bookedCount`, and call `EscrowService.cancelOrderEscrowInTx`.
   - Admin escrow release (`POST /api/escrow/release`) supports both `DELIVERED` and `PICKED_UP` orders.

5. **Web Portal (`src/`) & Flutter Mobile Apps (`mobile/traveller_app/`, `mobile/farmer_app/`)**
   - Web portal routes `/trips` (`TravellerTripsView`), `/cart` (`TravellerCartView`), Pickup Pass (`OrdersView`), and Pickup Slots (`ProduceView`).
   - Dedicated `mobile/traveller_app/` Flutter Beta supporting OTP & Email auth, EN/HI/KN translations + `VoiceHintButton`, Trips, Corridor Search, Cart & TTL Countdown, and Bookings + QR/OTP Pass (`qr_flutter`).
   - `mobile/farmer_app/` extended to support `READY_FOR_PICKUP`, OTP/QR Handover confirmation, and No-Show actions.
