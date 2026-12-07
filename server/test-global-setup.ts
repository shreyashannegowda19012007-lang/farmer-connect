import { execSync } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';

export default async function setup() {
  dotenv.config({ path: path.resolve(__dirname, '.env.test'), override: true });
  process.env.DATABASE_URL =
    process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/farmer_connect_test?schema=public';
  process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.DATABASE_URL;

  console.log('--- Resetting & Migrating PostgreSQL Test Database (farmer_connect_test) ---');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'inherit', env: process.env });

  console.log('--- Seeding PostgreSQL Test Database ---');
  execSync('npx tsx prisma/seed.ts', { stdio: 'inherit', env: process.env });
}
