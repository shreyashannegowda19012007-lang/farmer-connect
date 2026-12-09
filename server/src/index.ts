import http from 'http';
import { ENV } from './config/env';
import { logger } from './config/logger';
import { createApp } from './app';
import { disconnectPrisma } from './infra/prisma';
import { closeRedis } from './infra/redis';
import { closeQueues, startWorkers } from './infra/queues';
import { closeSocketServer, initSocketServer } from './infra/socket';

const app = createApp();

if (require.main === module) {
  startWorkers();

  const server = http.createServer(app);
  initSocketServer(server);

  server.listen(ENV.PORT, '0.0.0.0', () => {
    logger.info({ port: ENV.PORT, host: '0.0.0.0', env: ENV.NODE_ENV }, 'Farmer Connect server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    await closeSocketServer();
    server.close(async () => {
      await closeQueues();
      await closeRedis();
      await disconnectPrisma();
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

export default app;
