import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { load as loadYaml } from 'js-yaml';
import swaggerUi from 'swagger-ui-express';
import { ENV, validateEnv } from './config/env';
import { httpLogger } from './config/logger';
import { attachSentryErrorHandler, captureError, initSentry } from './config/sentry';
import { requestIdMiddleware } from './infra/middleware/requestId';
import { authenticate, authorize } from './infra/middleware/auth';
import { triggerReconciliationJob } from './infra/queues';

import authRoutes from './modules/auth/auth.routes';
import userRoutes from './modules/users/users.routes';
import produceRoutes from './modules/produce/produce.routes';
import requirementRoutes from './modules/requirements/requirements.routes';
import orderRoutes from './modules/orders/orders.routes';
import matchRoutes from './modules/matches/matches.routes';
import paymentRoutes from './modules/payments/payments.routes';
import escrowRoutes from './modules/escrow/escrow.routes';
import geoRoutes from './modules/geo/geo.routes';
import auditRoutes from './modules/audit/audit.routes';
import healthRoutes from './modules/health/health.routes';

initSentry();
validateEnv();

export function createApp() {
  const app = express();

  if (ENV.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(httpLogger);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      hsts: ENV.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    })
  );

  app.use(
    cors({
      origin: ENV.CORS_ORIGINS,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // OpenAPI 3.1 JSON & Swagger UI (disabled in production unless ENABLE_API_DOCS=true)
  const specPath = path.resolve(__dirname, '../openapi/openapi.yaml');
  const docsEnabled = ENV.NODE_ENV !== 'production' || ENV.ENABLE_API_DOCS;
  if (docsEnabled && fs.existsSync(specPath)) {
    const openapiDoc = loadYaml(fs.readFileSync(specPath, 'utf8')) as Record<string, unknown>;
    app.get('/api/openapi.json', (_req, res) => {
      res.json(openapiDoc);
    });
    app.use(
      '/api/docs',
      (_req: Request, res: Response, next: NextFunction) => {
        res.removeHeader('Content-Security-Policy');
        next();
      },
      swaggerUi.serve,
      swaggerUi.setup(openapiDoc)
    );
  }

  // Domain routes
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/produce', produceRoutes);
  app.use('/api/requirements', requirementRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/escrow', escrowRoutes);
  app.use('/api/geo', geoRoutes);
  app.use('/api/admin/audit-logs', auditRoutes);
  app.use('/api/health', healthRoutes);

  // Admin reconciliation job trigger via BullMQ + Redis
  app.post('/api/admin/reconciliation/run', authenticate, authorize(['ADMIN']), async (req, res) => {
    try {
      const result = await triggerReconciliationJob();
      res.json({ success: true, message: 'Reconciliation job completed', data: result });
    } catch (err) {
      req.log?.error({ err }, 'Reconciliation job failed');
      res.status(500).json({ success: false, message: 'Failed to run reconciliation job' });
    }
  });

  // 404 catch-all for unknown routes
  app.use((_req, res) => {
    res.status(404).json({ success: false, message: 'Route not found' });
  });

  attachSentryErrorHandler(app);

  // Malformed JSON and fallback error handler (never leaks stack traces in production)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ success: false, message: 'Invalid JSON payload' });
    }
    if (err) {
      captureError(err, { requestId: req.requestId, path: req.path });
      req.log?.error({ err }, 'Unhandled error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
    next();
  });

  return app;
}
