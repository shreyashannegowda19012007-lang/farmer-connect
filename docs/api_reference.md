# API Reference

## Base URL
All API endpoints are relative to `http://localhost:3001/api`.

## Response Format
The API uses a consistent JSON response format for all endpoints:

```json
{
  "success": true,
  "message": "Optional status message",
  "data": { ... }
}
```

---

## Authentication Endpoints

### 1. Register User
Registers a new user on the platform (`FARMER`, `FPO`, `BUYER`, or `TRAVELLER` — `ADMIN` is blocked) and issues a `15m` access JWT plus rotating `30d` refresh token cookie & body.

- **URL:** `/auth/register`
- **Method:** `POST`
- **Auth required:** No
- **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword",
    "name": "Full Name",
    "role": "FARMER",
    "location": "Optional Location"
  }
  ```
- **Success Response (201 Created):**
  ```json
  {
    "success": true,
    "message": "User registered successfully",
    "data": {
      "id": "uuid",
      "email": "user@example.com",
      "name": "Full Name",
      "role": "FARMER",
      "location": "Optional Location",
      "token": "eyJhbGciOi...",
      "user": {
        "id": "uuid",
        "email": "user@example.com",
        "name": "Full Name",
        "role": "FARMER",
        "location": "Optional Location"
      }
    }
  }
  ```
- **Error Responses:**
  - `400 Bad Request`: Invalid fields, invalid role, weak password (<8 chars), or email already in use.
  - `429 Too Many Requests`: Rate limit exceeded (outside test mode).

### 2. Login User
Authenticates a user and returns a 24h JWT.

- **URL:** `/auth/login`
- **Method:** `POST`
- **Auth required:** No
- **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "securepassword"
  }
  ```
- **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Login successful",
    "data": {
      "token": "eyJhbGciOi...",
      "user": {
        "id": "uuid",
        "email": "user@example.com",
        "name": "Full Name",
        "role": "FARMER",
        "location": "Location"
      }
    }
  }
  ```
- **Error Responses:**
  - `400 Bad Request`: Invalid email or missing password.
  - `401 Unauthorized`: Invalid credentials.

### 3. Get Current User
Retrieves the profile of the currently authenticated user.

- **URL:** `/auth/me`
- **Method:** `GET`
- **Auth required:** Yes (Bearer Token)
- **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "uuid",
        "email": "user@example.com",
        "name": "Full Name",
        "role": "FARMER",
        "location": "Location",
        "createdAt": "2026-09-24T00:00:00.000Z"
      }
    }
  }
  ```

### 4. Phone OTP & Refresh Token Endpoints
- `POST /api/auth/otp/request`: Validates phone (`+91XXXXXXXXXX` / E.164), enforces 60s cooldown & 5/hr Redis rate limit, stores HMAC-SHA256 OTP (`5m` TTL).
- `POST /api/auth/otp/verify`: Timing-safe verification (`maxAttempts = 5`), marks `phoneVerified = true`, creates non-`ADMIN` account if new, sets rotating `refreshToken`.
- `POST /api/auth/refresh`: Rotates refresh token from `HttpOnly` cookie or `{ refreshToken }` body; revokes full token `familyId` (`401`) on reuse detection.
- `POST /api/auth/logout` & `POST /api/auth/logout-all`: Revokes active refresh token(s) and clears cookie.

### 5. Spatial Geo & Admin Observability Endpoints
- `GET /api/produce/nearby?lat=...&lng=...&radiusKm=50&crop=...&grade=...`: Distance-sorted PostGIS `ST_DWithin` radius search.
- `GET /api/geo/corridor?startLat=...&startLng=...&endLat=...&endLng=...&bufferKm=25`: Straight-line PostGIS corridor search.
- `GET /api/admin/audit-logs` (`ADMIN`): Paginated immutable `AuditLog` query.
- `POST /api/admin/reconciliation/run` (`ADMIN`): Triggers BullMQ + Redis double-entry escrow reconciliation check.
- `GET /api/health` & `GET /api/health/ready`: Liveness and deep PostgreSQL + PostGIS + Redis readiness probes.
- `GET /api/openapi.json` & `GET /api/docs`: OpenAPI 3.1.0 specification and Swagger UI (dev/staging).

---

## Produce Endpoints

### 1. Get All Available Produce
- **URL:** `/produce`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any (returns `AVAILABLE` items with `quantity > 0`)
- **Optional Query Filters:** `crop`, `location`, `grade` / `qualityGrade`, `minQuantity` / `quantity`, `maxPrice` / `price`, `harvestDate`, `harvestFrom`, `harvestTo`

### 2. Get My Produce
- **URL:** `/produce/mine`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `FARMER`, `FPO`
- **Optional Query Filters:** Same filters as `GET /produce`, plus `status` (`AVAILABLE`, `COMMITTED`, `SOLD`)

### 3. Get Specific Produce
- **URL:** `/produce/:id`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any

### 4. Create Produce
- **URL:** `/produce`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `FARMER`, `FPO`
- **Request Body:**
  ```json
  {
    "crop": "Tomato",
    "quantity": 500,
    "harvestDate": "2026-09-12T00:00:00Z",
    "location": "Karnataka",
    "qualityGrade": "Grade A",
    "expectedPrice": 29
  }
  ```

### 5. Update Produce
- **URL:** `/produce/:id`
- **Method:** `PATCH`
- **Auth required:** Yes
- **Roles:** Owner or `ADMIN`

### 6. Delete Produce
- **URL:** `/produce/:id`
- **Method:** `DELETE`
- **Auth required:** Yes
- **Roles:** Owner or `ADMIN` (blocked if linked orders exist)

---

## Requirement Endpoints

### 1. Get Open Requirements
- **URL:** `/requirements`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `FARMER`, `FPO`, `ADMIN` see all `OPEN` requirements; `BUYER` sees only their own `OPEN` requirements.

### 2. Get My Requirements
- **URL:** `/requirements/mine`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `BUYER`

### 3. Get Specific Requirement
- **URL:** `/requirements/:id`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `FARMER`, `FPO`, `ADMIN`, or owning `BUYER` (`403` if another `BUYER` requests it).

### 4. Create Requirement
- **URL:** `/requirements`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `BUYER`
- **Request Body:**
  ```json
  {
    "crop": "Tomato",
    "quantity": 1000,
    "qualityGrade": "Grade A",
    "deliveryLocation": "Bengaluru"
  }
  ```

### 5. Update Requirement
- **URL:** `/requirements/:id`
- **Method:** `PATCH`
- **Auth required:** Yes
- **Roles:** Owner or `ADMIN`

### 6. Delete Requirement
- **URL:** `/requirements/:id`
- **Method:** `DELETE`
- **Auth required:** Yes
- **Roles:** Owner or `ADMIN` (blocked if linked orders exist)

---

## Order Endpoints

### 1. Get Orders
- **URL:** `/orders`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any (`ADMIN` sees all orders; others see orders where they are buyer or supplier; includes sorted `events`)

### 2. Get My Orders
- **URL:** `/orders/mine`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any (returns orders where authenticated user is buyer or supplier, with `events`)

### 3. Get Specific Order
- **URL:** `/orders/:id`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId`) or `ADMIN`

### 4. Create Order
- **URL:** `/orders`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `BUYER`
- **Request Body:**
  ```json
  {
    "produceId": "uuid",
    "requirementId": "uuid (optional)",
    "quantity": 100
  }
  ```
- **Behavior:** Atomically deducts `Produce.quantity` (marking `SOLD` at 0) and, when `requirementId` is supplied, validates crop/grade/quantity alignment and decrements `Requirement.quantity` (marking `FULFILLED` at 0).

### 5. Update Order Status
- **URL:** `/orders/:id/status`
- **Method:** `PATCH`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId`) or `ADMIN`
- **Request Body:**
  ```json
  {
    "status": "CONFIRMED",
    "description": "Optional status description",
    "location": "Optional location"
  }
  ```
- **Transition Rules:** Enforces `ALLOWED_TRANSITIONS` for all roles (terminal states `DELIVERED` and `CANCELLED` cannot be reopened). Buyers may only transition `IN_TRANSIT → DELIVERED` or cancel while `PENDING`/`CONFIRMED`. Suppliers cannot mark `DELIVERED` or cancel while `IN_TRANSIT`.

### 6. Get Order Traceability Events
- **URL:** `/orders/:id/events`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId`) or `ADMIN`

### 7. Get Order Payment
- **URL:** `/orders/:id/payment`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId`) or `ADMIN`
- **Response:** Returns `{ payment: Payment | null }`.

### 8. Get Order Escrow Entries
- **URL:** `/orders/:id/escrow`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId`) or `ADMIN`

---

## Matching Endpoints

### 1. Get Matches
- **URL:** `/matches`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `BUYER`, `FARMER`, `FPO`, `ADMIN`
- **Response:** Includes `matchingType: "SIMULATED_DETERMINISTIC_PROTOTYPE"` and `prototypeNotice`:
  - `BUYER`: Matches the buyer's open requirements against available produce (`matchedProduce`).
  - `ADMIN`: Matches all open requirements against available produce (`matchedProduce`).
  - `FARMER` / `FPO`: Matches the supplier's available produce against open buyer requirements (`matchedRequirements`).

---

## Payments (Mock) Endpoints

### 1. Initialize Payment
- **URL:** `/payments`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `BUYER`
- **Request Body:**
  ```json
  {
    "orderId": "uuid",
    "idempotencyKey": "unique-string-uuid"
  }
  ```

### 2. List Payments
- **URL:** `/payments`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any (`ADMIN` sees all; others see payments where they are buyer or order supplier)

### 3. Get Payment Details
- **URL:** `/payments/:id`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Owner (`buyerId` or `supplierId` via order) or `ADMIN`

### 4. Simulate Payment Webhook (Dev/Test Only)
- **URL:** `/payments/:id/simulate`
- **Method:** `POST`
- **Auth required:** Yes (Disabled with `403` when `NODE_ENV=production`)
- **Roles:** Owning `BUYER` or `ADMIN`
- **Request Body:**
  ```json
  {
    "success": true
  }
  ```

---

## Escrow (Simulated Ledger) Endpoints

### 1. Lock Escrow Funds
- **URL:** `/escrow/lock`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `BUYER` (requires `CAPTURED` payment and non-cancelled order)
- **Request Body:**
  ```json
  {
    "paymentId": "uuid",
    "idempotencyKey": "string"
  }
  ```

### 2. Release Escrow Funds
- **URL:** `/escrow/release`
- **Method:** `POST`
- **Auth required:** Yes
- **Roles:** `ADMIN` (requires `ESCROW_LOCKED` entry and `DELIVERED` order)
- **Request Body:**
  ```json
  {
    "paymentId": "uuid",
    "idempotencyKey": "string"
  }
  ```

### 3. List Escrow Ledger Entries
- **URL:** `/escrow`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** Any (`ADMIN` sees all entries; others see entries where they are buyer or supplier)

### 4. Get Specific Escrow Ledger Entry
- **URL:** `/escrow/:id`
- **Method:** `GET`
- **Auth required:** Yes
- **Roles:** `buyerId`, `supplierId`, or `ADMIN`
