# Database Design: Farmer Connect

This document outlines the Prisma schema design for the application (`server/prisma/schema.prisma`).

## 1. Entities & Relationships

### `User`
Represents the actors in the system (Farmers, FPOs, Buyers, Admins).
- **Primary Key:** `id` (UUID)
- **Fields:** `email` (Unique), `passwordHash`, `name`, `location`, `role` (`FARMER`, `FPO`, `BUYER`, `ADMIN`), `createdAt`, `updatedAt`.
- **Relationships:**
  - One-to-Many with `Produce` (as supplier), `Requirement` (as buyer), `Order` (`OrderBuyer` / `OrderSupplier`), `Payment`, and `EscrowLedger` (`EscrowBuyer` / `EscrowSupplier`).

### `Produce`
Represents the inventory added by Farmers or FPOs.
- **Primary Key:** `id` (UUID)
- **Fields:** `supplierId`, `crop` (String), `quantity` (Float), `harvestDate` (DateTime), `location` (String), `qualityGrade` (String), `expectedPrice` (Float), `status` (`AVAILABLE`, `COMMITTED`, `SOLD`), `createdAt`, `updatedAt`.
- **Indexes:** `supplierId`, `(status, quantity)`, `crop`.

### `Requirement`
Represents the procurement demand posted by Buyers.
- **Primary Key:** `id` (UUID)
- **Fields:** `buyerId`, `crop` (String), `quantity` (Float), `qualityGrade` (String), `deliveryLocation` (String), `status` (`OPEN`, `FULFILLED`, `CANCELLED`), `createdAt`, `updatedAt`.
- **Indexes:** `buyerId`, `(status, quantity)`, `crop`.

### `Order`
Represents an order placed by a Buyer against a Supplier's Produce (optionally linked to a `Requirement`).
- **Primary Key:** `id` (UUID)
- **Fields:** `produceId`, `requirementId` (optional), `buyerId`, `supplierId`, `agreedQuantity` (Float), `agreedPrice` (Float), `status` (`PENDING`, `CONFIRMED`, `PROCESSING`, `PICKUP`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`), `createdAt`, `updatedAt`.
- **Indexes:** `buyerId`, `supplierId`, `produceId`, `requirementId`, `status`.
- **Relationships:** Has many `OrderEvent`, `Payment`, and `EscrowLedger` records.

### `OrderEvent`
Represents the audit timeline of order and payment events.
- **Primary Key:** `id` (UUID)
- **Fields:** `orderId`, `status`, `description`, `location` (optional), `createdAt`.
- **Indexes:** `orderId`.

### `Payment`
Represents a simulated payment intent and settlement state for an order.
- **Primary Key:** `id` (UUID)
- **Fields:** `orderId`, `buyerId`, `amount` (Int, stored in paise), `currency` (`INR`), `status` (`PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `CANCELLED`, `REFUNDED`), `provider` (`MOCK_PROVIDER`), `providerTxId`, `idempotencyKey` (Unique), `failureReason`, `createdAt`, `updatedAt`, `completedAt`.
- **Indexes:** `orderId`, `buyerId`, `status`.

### `EscrowLedger`
Append-only double-entry style simulated ledger for fund locks, releases, and cancellation refunds.
- **Primary Key:** `id` (UUID)
- **Fields:** `orderId`, `paymentId`, `buyerId`, `supplierId`, `entryType` (`ESCROW_LOCKED`, `ESCROW_RELEASED`, `ESCROW_CANCELLED`, `SIMULATED_REFUND`), `amount` (Int, paise), `currency` (`INR`), `direction` (`CREDIT`, `DEBIT`), `idempotencyKey` (Unique), `description`, `createdAt`.
- **Constraints & Indexes:** Composite unique `@@unique([paymentId, entryType])`; indexes on `orderId`, `buyerId`, `supplierId`.

## 2. Constraints & Data Integrity
- **Foreign Keys:** Prevent deletion of `User`, `Produce`, or `Order` records when referenced by dependent records (`ON DELETE RESTRICT`).
- **Validation:** Positive quantities/prices, valid UUIDs, and string types are enforced at the application layer (`server/src/utils/validation.ts`).
- **Consistency:** Order creation and cancellation run inside `prisma.$transaction`, atomically updating `Produce`, `Requirement`, `Payment`, `OrderEvent`, and `EscrowLedger`.

## 3. Local Development & Migrations (SQLite)
- **Database Provider:** SQLite (`DATABASE_URL="file:./dev.db"`)
- **Apply Migrations:** `npx prisma migrate deploy`
- **Seed Command:** `npm run seed` (runs `npx prisma db seed`)

## 4. SQLite Schema Limitations & PostgreSQL Migration Path
- **No Native Enum Support:** SQLite does not support native database enums, so `role` and status columns use `String` fields validated in application code.
- **Production Recommendation:** Moving to PostgreSQL requires updating `datasource db` provider to `postgresql`, converting string role/status fields to Prisma `enum`s, regenerating migrations, and adding row-level locking (`SELECT ... FOR UPDATE`) where needed for high concurrency.
