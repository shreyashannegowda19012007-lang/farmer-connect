import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverDir = path.join(rootDir, 'server');

function run(cmd, cwd) {
  const res = spawnSync(cmd, { cwd, stdio: 'inherit', shell: true });
  return res.status ?? 1;
}

let exitCode = run('npm run build', rootDir);
if (exitCode === 0) {
  exitCode = run('npm run build', serverDir);
}
if (exitCode === 0) {
  exitCode = run('npx playwright test', rootDir);
}

process.exit(exitCode);
