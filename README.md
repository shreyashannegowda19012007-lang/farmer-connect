# Farmer Connect

Farmer Connect is a full-stack agricultural supply chain platform connecting local farmers and aggregators (FPOs) directly with commercial buyers. By removing intermediaries, it enhances market transparency, ensures fair pricing, and coordinates order fulfillment with simulated escrow accounting.

**Disclaimer**: This project is currently in a *Simulation / Prototype* phase. It relies on a local SQLite database and uses mocked payment gateways and simulated escrow ledgers. It is **not** approved for handling real fiat funds.

---

## 🚀 Features

- **Role-Based Access**: Specialized dashboards for Farmers, FPOs, Buyers, and Admins.
- **Produce Management**: Farmers and FPOs can list, filter, edit, and manage harvest inventory (Buyers filter marketplace produce by crop, location, grade, quantity, price, and harvest date).
- **Demand Requirements**: Buyers can post specific crop procurement requirements with automatic fulfillment tracking on matched orders.
- **Deterministic Demand Matching**: Case-insensitive crop and normalized grade matching pairs available produce with open buyer requirements.
- **Logistics & Traceability**: Strict role-enforced state machine tracking orders from `PENDING` to `DELIVERED`, with full `OrderEvent` audit timelines.
- **Simulated Financial Ledgers**: Idempotent mock payment gateways and append-only double-entry simulated escrow ledgers tracking lock, release, and cancellation refunds.
- **AI Mockups**: UI integrations demonstrating where Price Intelligence, Demand Forecasting, Computer Vision Quality Checks, and Assistant chat slot into a future architecture.

---

## 🛠️ Technology Stack

- **Frontend**: React, TypeScript, Vite, Recharts, Lucide React
- **Backend**: Node.js, Express 5, TypeScript, Helmet, Express Rate Limit
- **Database**: SQLite (Local Dev) / Prisma ORM
- **Security**: JWT Authentication, bcrypt password hashing, strict CORS allowlists, request validation

---

## 📂 Project Structure

```bash
farmer-connect-main/
├── README.md
├── QUICKSTART.md              # 5-minute setup guide
├── PROJECT_HANDOVER.md        # Architectural handover notes
├── package.json               # Root frontend package
├── src/                       # React frontend source code
│   ├── App.tsx                # Application shell, react-router-dom route guards, and state orchestration
│   ├── components/            # Auth, Landing, Modals, Payment/Escrow widgets, Charts
│   ├── components/views/      # Role-specific dashboard and feature views
│   ├── lib/api.ts             # Centralized API fetch wrapper with 401 session handling
│   └── types/index.ts         # Shared TypeScript domain interfaces
├── docs/                      # Architecture, API, audit, and deployment documentation
└── server/                    # Node.js Express backend
    ├── package.json           # Backend package scripts
    ├── prisma/
    │   ├── migrations/        # Prisma SQL migrations
    │   ├── schema.prisma      # DB schema models and indexes
    │   └── seed.ts            # Bootstraps demo data
    └── src/
        ├── config/env.ts      # Environment parsing & validation
        ├── index.ts           # Express entry point & security middleware
        ├── middleware/        # JWT & RBAC guards
        ├── routes/            # REST API controllers
        ├── services/          # Payment & escrow ledger business logic
        └── utils/             # Input validation & normalization helpers
```

---

## ⚙️ Installation and Setup

### 1. Prerequisites
- Node.js (v18+)
- npm

### 2. Environment Variables
Create a `.env` file in the root folder (see `.env.example`):
```env
VITE_API_BASE_URL=http://localhost:3001/api
```

Create a `.env` file in the `server/` folder (see `server/.env.example`):
```env
NODE_ENV=development
PORT=3001
JWT_SECRET="your-super-secret-jwt-key-at-least-32-chars"
DATABASE_URL="file:./dev.db"
CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"
```

### 3. Installation & Database Setup
```bash
# Install root (frontend) dependencies
npm install

# Install server dependencies and generate Prisma client
cd server
npm install
npx prisma generate

# Apply database migrations
npx prisma migrate deploy

# Seed the database with demo accounts and sample data
npm run seed
```

### 4. Running the Application
Open two separate terminal windows:

**Terminal 1: Backend**
```bash
cd server
npm run dev
```

**Terminal 2: Frontend**
```bash
# From the root directory
npm run dev
```
Navigate to `http://localhost:5173`.

### 5. Running Tests, CI & Builds
To run the automated Vitest backend integration tests (8 files, 68 tests):
```bash
cd server
npm test
```

To run the full Playwright end-to-end browser verification suite (5 suites):
```bash
npm run test:e2e
```

GitHub Actions CI (`.github/workflows/ci.yml`) automatically runs frontend/backend `tsc --noEmit`, production builds, `prisma migrate deploy`, `npm run seed`, Vitest backend tests, and Playwright E2E tests on pushes and pull requests to `main`.

To build for production:
```bash
# Build frontend
npm run build

# Build backend
cd server
npm run build
```

---

## 🔑 Demo Accounts

The following accounts are generated during `npm run seed` (`npx prisma db seed`).
**Password for all demo accounts**: `password123`

- **Farmer**: `farmer@demo.com`
- **FPO**: `fpo@demo.com`
- **Buyer**: `buyer@demo.com`
- **Admin**: `admin@demo.com`

---

## 🔌 API Overview

All routes are prefixed with `/api`.
- `/auth`: Registration, Login, Token validation (`/me`)
- `/produce`: Inventory listing, editing, filtering, and deletion
- `/requirements`: Buyer demand posting, visibility isolation, and tracking
- `/matches`: Deterministic case-insensitive matching connecting requirements to produce
- `/orders`: Order creation, tracking, strict status updates, timeline events, payment/escrow lookups
- `/payments`: Simulated mock payment intent generation and dev-only webhook simulation
- `/escrow`: Append-only internal ledger tracking simulated fund locks, releases, and cancellation refunds

---

## ⚠️ Known Limitations
- **SQLite Database**: The database is local file-based and does not scale horizontally. Production scale requires migrating `schema.prisma` to PostgreSQL.
- **Simulated Financials**: Payments and Escrow do not connect to a real banking or payment gateway.
- **Mocked AI**: Charts, price intelligence, assistant responses, and computer vision results are simulated for UI demonstration purposes only.

For detailed architecture handovers, please read `PROJECT_HANDOVER.md` and review the `docs/` folder.
