import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default async function globalSetup() {
  const serverDir = path.resolve(__dirname, '../server');
  const e2eDbUrl =
    process.env.E2E_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/farmer_connect_e2e?schema=public';
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  const env = {
    ...process.env,
    DATABASE_URL: e2eDbUrl,
    DIRECT_URL: e2eDbUrl,
    REDIS_URL: redisUrl,
    NODE_ENV: 'development',
  };

  // Clear stale Redis rate-limit / OTP counters before E2E run
  execSync(
    'node -e "const Redis=require(\'ioredis\');const r=new Redis(process.env.REDIS_URL);Promise.all([r.keys(\'rl:auth:*\'),r.keys(\'otp:*\')]).then(async([a,b])=>{const k=[...a,...b];if(k.length)await r.del(...k);await r.quit();});"',
    { cwd: serverDir, stdio: 'inherit', env }
  );

  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
    cwd: serverDir,
    stdio: 'inherit',
    env,
  });

  execSync('npx tsx prisma/seed.ts', {
    cwd: serverDir,
    stdio: 'inherit',
    env,
  });
}
