import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default async function globalTeardown() {
  const prismaDir = path.resolve(__dirname, '../server/prisma');
  for (const file of ['e2e.db', 'e2e.db-journal']) {
    const target = path.join(prismaDir, file);
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // Ignore if file lock is releasing asynchronously on Windows
      }
    }
  }
}
