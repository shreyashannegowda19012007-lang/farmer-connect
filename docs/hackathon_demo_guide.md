# Farmer Connect — Hackathon Demonstration Guide

This guide details how to demonstrate the Farmer Connect application cleanly, ensuring all simulated features are presented transparently and all workflows function reliably.

**DISCLAIMER**: The application remains a local simulation. It is not approved for handling real funds. Payment processing, escrow custody, AI forecasting, and CV quality grading are simulated.

---

## 1. Environment & Setup

Ensure your local environment has Node.js (v18+) and npm installed.

### Environment Variables (`server/.env`)
Create `.env` in `/server` (from `server/.env.example`):
```env
NODE_ENV="development"
PORT=3001
JWT_SECRET="your-super-secret-jwt-key-at-least-32-chars"
DATABASE_URL="file:./dev.db"
CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"
```

### Initializing the Demo
From the root directory, run:

```bash
# 1. Install dependencies
npm install
cd server && npm install

# 2. Reset, migrate, and seed the database
npx prisma migrate reset --force
# (Or on a fresh DB: npx prisma migrate deploy && npm run seed)

# 3. Start the application stack
# Terminal 1: Backend
npm run dev

# Terminal 2: Frontend (from project root)
cd ..
npm run dev
```
Open `http://localhost:5173`.

---

## 2. Demo Accounts

The seed script (`npm run seed`) creates four demo accounts (all with password `password123`):

| Role | Email | Password | UI Capabilities |
| :--- | :--- | :--- | :--- |
| **Farmer** | `farmer@demo.com` | `password123` | List produce, view demand matches, advance fulfillment to `IN_TRANSIT`, view AI Forecast & Price Intelligence |
| **FPO** | `fpo@demo.com` | `password123` | Same supplier capabilities as Farmer |
| **Buyer** | `buyer@demo.com` | `password123` | Browse produce, post requirements, purchase matches, simulate payment & escrow lock, confirm delivery (`DELIVERED`) |
| **Admin** | `admin@demo.com` | `password123` | View all orders, platform matches, Escrow Ledger, and release escrow after delivery |

*Note: Use the quick-fill buttons on the Sign In screen to populate any demo account.*

---

## 3. Recommended Demonstration Workflow

### Step A: The Farmer (Supply Creation)
1. Log in as **Farmer** (`farmer@demo.com`).
2. Navigate to **My Produce** and add a produce listing (e.g., 500 kg of Onion, Grade A).
3. Show the **AI Forecast** tab to demonstrate where demand forecasting plugs into supplier planning.

### Step B: The Buyer (Demand & Order)
1. In an Incognito window (or after logging out), log in as **Buyer** (`buyer@demo.com`).
2. Navigate to **Requirements & Matches** and post a requirement (e.g., 200 kg of Onion, Grade A).
3. Either click **Purchase Match** directly from **Requirements & Matches**, or browse **Find Produce** and click **Order Produce**.
4. The UI navigates to **Orders & Tracking** with a confirmation banner.

### Step C: Simulated Payment & Escrow Lock
1. On the newly created order in **Orders & Tracking**, click **Initialize Payment Intent**.
2. Click **Simulate Bank Success**.
3. Click **Lock Funds in Escrow**.

### Step D: Fulfillment & Delivery
1. Log back in as **Farmer**, open **Orders & Tracking**, and advance the order through `CONFIRMED` → `PROCESSING` → `PICKUP` → `IN_TRANSIT`.
2. Log back in as **Buyer** and click **Confirm Receipt (Delivered)** to transition `IN_TRANSIT` → `DELIVERED`.

### Step E: The Admin (Escrow Release)
1. Log in as **Admin** (`admin@demo.com`).
2. Open **All Orders**, locate the `DELIVERED` order, and click **Release Escrow to Supplier**.
3. Open **Escrow Ledger** to inspect the `ESCROW_LOCKED` and `ESCROW_RELEASED` audit records.

---

## 4. Troubleshooting
- **Missing Data?** Ensure both backend (`:3001`) and frontend (`:5173`) are running and `.env` files exist.
- **CORS Error?** Ensure `CORS_ORIGINS` in `server/.env` matches the frontend origin (`http://localhost:5173`).
