import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ENV, validateEnv } from './config/env';
import { prisma } from './prismaClient';

import authRoutes from './routes/auth';
import produceRoutes from './routes/produce';
import requirementRoutes from './routes/requirements';
import orderRoutes from './routes/orders';
import matchRoutes from './routes/matches';
import paymentRoutes from './routes/payments';
import escrowRoutes from './routes/escrow';

validateEnv();

const app = express();
const port = ENV.PORT;

app.use(helmet());
app.use(cors({
  origin: ENV.CORS_ORIGINS
}));
app.use(express.json({ limit: '1mb' }));

// Rate limiting on login/register attempts in non-test environments (do not throttle /me session checks)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test' || req.path === '/me',
  message: { success: false, message: 'Too many authentication attempts, please try again later.' }
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/produce', produceRoutes);
app.use('/api/requirements', requirementRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/escrow', escrowRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 404 catch-all for unknown routes
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Malformed JSON and fallback error handler
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ success: false, message: 'Invalid JSON payload' });
  }
  if (err) {
    console.error('Unhandled error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
  next();
});

if (require.main === module) {
  const server = app.listen(port, () => {
    console.log(`Server listening on port ${port}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

export default app;
