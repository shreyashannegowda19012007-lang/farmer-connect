# Farmer Connect

Farmer Connect is a modular full-stack agricultural supply chain platform connecting local farmers and aggregators (FPOs) directly with commercial buyers, backed by **PostgreSQL 16 + PostGIS 3.4**, **Redis 7 + BullMQ**, **Phone OTP + Refresh Token Rotation**, **Immutable Audit Logging**, and **OpenAPI 3.1**.

**Disclaimer**: Financial settlement (Payment Gateway & Escrow Ledger), deterministic crop matching, and AI intelligence modules remain in a **Simulation / Prototype** phase and are **not** approved for handling real fiat funds.

---

## Architecture & Key Features

- **Modular Monolith Backend (`server/src/`)**: NestJS-style domain modules (`auth`, `users`, `produce`, `requirements`, `matches`, `orders`, `payments`, `escrow`, `geo`, `audit`, `health`).
- **PostgreSQL 16 + PostGIS 3.4**: Native database enums, `CHECK` constraints, partial unique active-payment index, and `GIST` spatial indexes powering radius (`GET /api/produce/nearby`) and corridor (`GET /api/geo/corridor`) queries.
- **Hardened Auth**: Email + password (`bcrypt`, `HS256` `15m` access JWT) plus **Phone OTP** (`mock` sandbox / `MSG91` HTTP provider) and **30d rotating opaque refresh tokens** with family reuse detection.
- **Redis 7 + BullMQ**: Distributed auth rate-limiting, concurrency locks, health checks (`/api/health/ready`), notification stubs, and on-demand double-entry ledger reconciliation (`POST /api/admin/reconciliation/run`).
- **Observability & OpenAPI 3.1**: Structured `pino` JSON logging with token/OTP redaction, `X-Request-Id` tracing, `@sentry/node` PII-scrubbing integration, and Swagger UI at `/api/docs` (`/api/openapi.json`).
- **React + TypeScript SPA (`src/`)**: `react-router-dom` role-guarded routing, silent access-token refresh, Phone OTP login option, 6-parameter produce filtering, payment failure recovery, and mandatory prototype/simulation disclosures.

---

## Local Infrastructure & Setup

### 1. Prerequisites
- Node.js 20+ and npm
- Docker & Docker Compose (or local PostgreSQL 16 + PostGIS 3.4 & Redis 7)

### 2. Start PostgreSQL + PostGIS & Redis
```bash
docker compose up -d postgres redis
```
This initializes `farmer_connect`, `farmer_connect_test`, and `farmer_connect_e2e` with `postgis` and `uuid-ossp`.

### 3. Environment Configuration
Copy `.env.example` to `.env` in both the root directory and `server/`. See `server/.env.example` for `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `OTP_PROVIDER`, `SENTRY_DSN`, and `CORS_ORIGINS`.

### 4. Install, Migrate & Seed
```bash
npm install
cd server
npm install
npx prisma generate
npx prisma migrate deploy
npm run seed
```

### 5. Run Dev Servers
- Backend: `cd server && npm run dev` (`http://localhost:3001`, API docs at `http://localhost:3001/api/docs`)
- Frontend: `npm run dev` (`http://localhost:5173`)

### 6. Demo Accounts (`password123`)
- **Farmer**: `farmer@demo.com` (`+919876543210`)
- **FPO**: `fpo@demo.com` (`+919876543211`)
- **Buyer**: `buyer@demo.com` (`+919876543212`)
- **Admin**: `admin@demo.com` (`+919876543213`)

---

## Verification, Testing & IaC

```bash
# Typecheck frontend & backend
npx tsc --noEmit && cd server && npx tsc --noEmit

# Build production artifacts
npm run build && cd server && npm run build

# Validate OpenAPI 3.1.0 spec
npm run openapi:validate

# Backend Vitest suite against PostgreSQL + PostGIS + Redis (9 files, 72 tests)
cd server && npm test

# Full Playwright browser E2E suite against compiled server + Vite preview (6 suites)
npm run test:e2e
```

- **CI/CD**: `.github/workflows/ci.yml` spins up `postgis/postgis:16-3.4-alpine` and `redis:7-alpine` to run typechecks, builds, OpenAPI validation, migrations, Vitest, and Playwright E2E. `.github/workflows/deploy-staging.yml` handles ECR image push and ECS Fargate rollout.
- **Terraform (AWS Mumbai `ap-south-1`)**: See `infra/terraform/README.md` for VPC, Multi-AZ-ready RDS PostgreSQL 16 (PITR), encrypted ElastiCache Redis 7, S3/CloudFront, ECS Fargate, and CloudWatch alarms.
- **Security Sign-off**: See `docs/phase1_security_checklist.md`.
