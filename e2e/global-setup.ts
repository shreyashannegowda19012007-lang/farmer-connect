import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default async function globalSetup() {
  const serverDir = path.resolve(__dirname, '../server');
  const env = {
    ...process.env,
    DATABASE_URL: 'file:./e2e.db',
    NODE_ENV: 'development',
  };

  execSync('npx prisma db push --force-reset --skip-generate', {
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
