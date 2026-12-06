# User Workflows & Access Matrix

This document summarizes the implemented workflows and role permissions across the Farmer Connect application.

## 1. Roles & Permissions
- **Farmer (`FARMER`)**: Manages own produce listings, views matched buyer demand, advances own order fulfillment (`PENDING` → `IN_TRANSIT`), and explores AI Forecast, Price Intelligence, and Quality Check prototypes.
- **FPO (`FPO`)**: Shares supplier capabilities with `FARMER` for aggregated regional produce management.
- **Buyer (`BUYER`)**: Browses available produce, posts and views own requirements, purchases matched or marketplace produce, simulates payment & escrow lock, cancels `PENDING`/`CONFIRMED` orders, and confirms delivery (`IN_TRANSIT` → `DELIVERED`).
- **Admin (`ADMIN`)**: Views all orders, platform matches, and the simulated Escrow Ledger; releases locked escrow funds after delivery.

## 2. Implemented Core Workflows

### Authentication (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`)
- Users sign in with email/password or register as `FARMER`, `FPO`, or `BUYER` (`ADMIN` cannot self-register).
- Emails are trimmed and lowercased; passwords are hashed with `bcrypt` and validated (`>= 8` chars); JWTs expire in 24h.

### Produce Management (`/api/produce`, `/api/produce/mine`)
- Farmers/FPOs create, filter, edit (`PATCH`), and delete (`DELETE`) produce batches. Deletion and marking `SOLD` are blocked if active linked orders exist.
- Buyers filter available produce by crop, location, grade, minimum quantity, maximum price, and harvest date.

### Requirements & Matching (`/api/requirements`, `/api/matches`)
- Buyers post crop requirements (`OPEN`), isolated from other buyers.
- `/api/matches` pairs open requirements and available produce using case-insensitive crop matching and normalized quality grades (`"Grade A"` ↔ `"A"`).
- Ordering against a `requirementId` deducts `Requirement.quantity` and marks it `FULFILLED` once satisfied.

### Order Fulfillment & Escrow (`/api/orders`, `/api/payments`, `/api/escrow`)
- `POST /api/orders` atomically deducts produce inventory inside `prisma.$transaction`.
- `PATCH /api/orders/:id/status` enforces role-specific transitions and creates `OrderEvent` audit logs.
- Cancelling an order restocks produce, restores linked requirement quantities, cancels `PENDING`/`AUTHORIZED` payments, records `ESCROW_CANCELLED` for locked escrow, and marks `CAPTURED` payments `REFUNDED`.
- `POST /api/escrow/release` is restricted to `ADMIN` on `DELIVERED` orders with `ESCROW_LOCKED` funds.
