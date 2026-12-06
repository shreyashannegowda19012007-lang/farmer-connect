import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverDir = path.join(rootDir, 'server');
const prismaDir = path.join(serverDir, 'prisma');

function run(cmd, cwd) {
  const res = spawnSync(cmd, { cwd, stdio: 'inherit', shell: true });
  return res.status ?? 1;
}

function cleanupE2eDb() {
  for (const file of ['e2e.db', 'e2e.db-journal', 'e2e.db-wal', 'e2e.db-shm']) {
    const target = path.join(prismaDir, file);
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // Best-effort cleanup
      }
    }
  }
}

let exitCode = 0;
try {
  exitCode = run('npm run build', rootDir);
  if (exitCode === 0) {
    exitCode = run('npm run build', serverDir);
  }
  if (exitCode === 0) {
    exitCode = run('npx playwright test', rootDir);
  }
} finally {
  cleanupE2eDb();
}

process.exit(exitCode);
