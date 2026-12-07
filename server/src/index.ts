import { ENV } from './config/env';
import { logger } from './config/logger';
import { createApp } from './app';
import { prisma } from './infra/prisma';
import { closeRedis } from './infra/redis';
import { closeQueues, startWorkers } from './infra/queues';

const app = createApp();

if (require.main === module) {
  startWorkers();

  const server = app.listen(ENV.PORT, () => {
    logger.info({ port: ENV.PORT, env: ENV.NODE_ENV }, 'Farmer Connect server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    server.close(async () => {
      await closeQueues();
      await closeRedis();
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

export default app;
