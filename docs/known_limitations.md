# Known Limitations

This document discloses the intentional constraints and scaling boundaries of the current Farmer Connect prototype.

## 1. Financial Simulation
- **Constraint**: The payment gateway and escrow ledger are 100% simulated.
- **Resolution Path**: Integrate Razorpay Route, Stripe Connect, or a banking escrow provider to facilitate real fiat transfers, webhooks, payouts, and KYC compliance.

## 2. Database Constraints (SQLite vs PostgreSQL)
- **Constraint**: The application runs on SQLite (`provider = "sqlite"` in `server/prisma/schema.prisma`) using `String` fields instead of native database `enum`s, and does not scale horizontally across multiple backend instances.
- **Resolution Path**: Switch `schema.prisma` datasource to `postgresql`, convert role/status strings to Prisma `enum`s, generate PostgreSQL migrations, and use explicit row-level locking (`SELECT ... FOR UPDATE`) where high write concurrency is required.

## 3. AI Predictive Modules
- **Constraint**: Demand Forecasting, Price Intelligence, Computer Vision Quality Grading, and the Farmer Connect Assistant currently use simulated frontend logic and static datasets.
- **Resolution Path**: Deploy dedicated ML inference services or external AI APIs backed by historical mandi and crop inspection datasets.

## 4. Logistics Tracking
- **Constraint**: Order fulfillment states (`PENDING` → `IN_TRANSIT` → `DELIVERED`) are advanced manually through API/UI actions.
- **Resolution Path**: Integrate carrier tracking APIs and GPS/webhook updates.

## 5. Notifications
- **Constraint**: No SMS, push, or email notifications are sent for order events, matches, or password resets.
- **Resolution Path**: Integrate SMS/email providers (e.g., Twilio, SendGrid/AWS SES).
