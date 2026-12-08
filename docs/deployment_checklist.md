# Deployment Checklist

The Farmer Connect application is built using a React (Vite) frontend and an Express/TypeScript backend. Ensure the following configurations are met before deploying.

## 1. Environment Configuration (`server/.env`)
The production environment *must* explicitly define:
- `NODE_ENV=production`
- `JWT_SECRET` and `JWT_REFRESH_SECRET` (Cryptographically secure, distinct random 32+ character strings. The backend exits with code `1` on startup if `JWT_SECRET` is omitted or under 32 characters in production).
- `DATABASE_URL` and `DIRECT_URL` (`postgresql://...` pointing to PostgreSQL 16 + PostGIS 3.4, plus optional `DATABASE_READ_REPLICA_URL`).
- `REDIS_URL` (`redis://...` or `rediss://...` pointing to Redis 7 for rate limiting, reservation locks, caching, and BullMQ queues).
- `PORT` (Integer 1–65535, typically injected by the hosting provider; defaults to `3001`).
- `CORS_ORIGINS` (Comma-separated list of allowed frontend origins, e.g., `https://app.farmerconnect.in`).

Frontend (`/.env`):
- `VITE_API_BASE_URL` (e.g., `https://api.farmerconnect.in/api`).

## 2. Build Pipeline
Execute these commands sequentially in your CI/CD pipeline:
1. `npm install` (Root directory)
2. `npm run build` (Compiles React/TypeScript via Vite into `dist/`)
3. `cd server && npm install`
4. `cd server && npx prisma generate`
5. `cd server && npm run build` (Compiles Express into `server/dist/`)

## 3. Database Initialization (PostgreSQL 16 + PostGIS 3.4)
- **Extensions**: Ensure `postgis` and `uuid-ossp` extensions are enabled in the target database (`infra/docker/init-databases.sql` does this locally).
- **Migration**: Run `npx prisma migrate deploy` inside `server/` before rolling out new ECS/container tasks.
- **Seed**: Optionally run `npm run seed` (`npx prisma db seed`) in staging/dev only — never seed demo users in live production.

## 4. Frontend Serving
The frontend uses `react-router-dom` (`BrowserRouter`) with clean routes (`/`, `/login`, `/dashboard`, `/produce`, `/find-produce`, `/matches`, `/orders`, `/escrow`, `/price`, `/forecast`, `/quality`, `/account/privacy`) and role-based route guards. Static hosts (CloudFront/S3, Vercel, Netlify, Nginx — see root `Dockerfile`) must configure SPA fallback rewrites to `index.html`.

## 5. Security & Runbook
- Verify `CORS_ORIGINS` strictly lists only trusted frontend origins.
- Verify `NODE_ENV=production` disables `POST /api/payments/:id/simulate` (`403`).
- Ensure `.env` files are excluded from version control and container images.
- For full AWS Mumbai provisioning, Secrets Manager wiring, and sandbox-to-live vendor cutover, see [Deployment & Vendor Cutover Runbook](deployment_and_cutover_runbook.md).
