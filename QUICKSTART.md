# Farmer Connect — Quickstart Guide

Get the Farmer Connect PostgreSQL + PostGIS + Redis stack running in under 5 minutes.

## 1. Start PostgreSQL (PostGIS) & Redis
```bash
docker compose up -d postgres redis
```

## 2. Configure Environment
```bash
cp .env.example .env
cp server/.env.example server/.env
```

## 3. Install, Migrate & Seed
```bash
npm install
cd server
npm install
npx prisma generate
npx prisma migrate deploy
npm run seed
cd ..
```

## 4. Start Development Servers
Terminal 1 (Backend API + BullMQ Workers):
```bash
cd server
npm run dev
```

Terminal 2 (Frontend UI):
```bash
npm run dev
```

Open `http://localhost:5173` (or `http://localhost:3001/api/docs` for Swagger UI).

## 5. Demo Credentials (`password123`)
| Role | Email | Phone |
| :--- | :--- | :--- |
| **Farmer** | `farmer@demo.com` | `+919876543210` |
| **FPO** | `fpo@demo.com` | `+919876543211` |
| **Buyer** | `buyer@demo.com` | `+919876543212` |
| **Admin** | `admin@demo.com` | `+919876543213` |
