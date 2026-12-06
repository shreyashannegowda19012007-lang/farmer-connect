# Deployment Checklist

The Farmer Connect application is built using a React (Vite) frontend and an Express/TypeScript backend. Ensure the following configurations are met before deploying.

## 1. Environment Configuration (`server/.env`)
The production environment *must* explicitly define:
- `NODE_ENV=production`
- `JWT_SECRET` (Must be a cryptographically secure, random 32+ character string. The backend exits with code `1` on startup if omitted or under 32 characters in production).
- `DATABASE_URL="file:./dev.db"` (Or a persistent volume path / PostgreSQL connection if migrated).
- `PORT` (Integer 1–65535, typically injected by the hosting provider; defaults to `3001`).
- `CORS_ORIGINS` (Comma-separated list of allowed frontend origins, e.g., `https://farmer-connect-demo.com`).

Frontend (`/.env`):
- `VITE_API_BASE_URL` (e.g., `https://api.farmer-connect-demo.com/api`).

## 2. Build Pipeline
Execute these commands sequentially in your CI/CD pipeline:
1. `npm install` (Root directory)
2. `npm run build` (Compiles React/TypeScript via Vite into `dist/`)
3. `cd server && npm install`
4. `cd server && npx prisma generate`
5. `cd server && npm run build` (Compiles Express into `server/dist/`)

## 3. Database Initialization (SQLite specific)
Since SQLite is file-based, deploying to an ephemeral stateless container will wipe data on restart.
- **Requirement**: Mount a persistent volume for the SQLite database directory.
- **Migration**: Run `npx prisma migrate deploy` inside `server/` on startup.
- **Seed**: Optionally run `npm run seed` (`npx prisma db seed`) to populate demo accounts.

## 4. Frontend Serving
The frontend uses `react-router-dom` (`BrowserRouter`) with clean routes (`/`, `/login`, `/dashboard`, `/produce`, `/find-produce`, `/matches`, `/orders`, `/escrow`, `/price`, `/forecast`, `/quality`) and role-based route guards. Static hosts (Vercel, Netlify, Nginx) must configure SPA fallback rewrites to `index.html` (`vite preview` and `vite dev` handle this automatically).

## 5. Security & Verification
- Verify `CORS_ORIGINS` strictly lists only trusted frontend origins.
- Verify `NODE_ENV=production` disables `POST /api/payments/:id/simulate` (`403`).
- Ensure `.env` and `*.db` files are excluded from version control and container images.
