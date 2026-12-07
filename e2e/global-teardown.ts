import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default async function globalTeardown() {
  const serverDir = path.resolve(__dirname, '../server');
  const e2eDbUrl =
    process.env.E2E_DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/farmer_connect_e2e?schema=public';
  try {
    execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
      cwd: serverDir,
      stdio: 'ignore',
      env: {
        ...process.env,
        DATABASE_URL: e2eDbUrl,
        DIRECT_URL: e2eDbUrl,
      },
    });
  } catch {
    // Non-fatal teardown cleanup
  }
}
