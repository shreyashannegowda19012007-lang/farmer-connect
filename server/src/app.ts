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
import { latencyTrackerMiddleware } from './infra/middleware/latencyTracker';
import { authenticate, authorize } from './infra/middleware/auth';
import {
  registerNotificationDispatcher,
  registerPayoutExecutor,
  registerPilotMetricsExecutor,
  registerReconciliationExecutor,
  registerReservationSweeper,
  triggerReconciliationJob,
} from './infra/queues';

import authRoutes from './modules/auth/auth.routes';
import userRoutes from './modules/users/users.routes';
import { legalRouter, userPrivacyRouter } from './modules/users/privacy.routes';
import produceRoutes from './modules/produce/produce.routes';
import requirementRoutes from './modules/requirements/requirements.routes';
import orderRoutes from './modules/orders/orders.routes';
import matchRoutes from './modules/matches/matches.routes';
import paymentRoutes from './modules/payments/payments.routes';
import escrowRoutes from './modules/escrow/escrow.routes';
import geoRoutes from './modules/geo/geo.routes';
import auditRoutes from './modules/audit/audit.routes';
import healthRoutes from './modules/health/health.routes';
import mediaRoutes from './modules/media/media.routes';
import farmersRoutes from './modules/farmers/farmers.routes';
import adminKycRoutes from './modules/admin/adminKyc.routes';
import fpoRoutes from './modules/fpo/fpo.routes';
import tripsRoutes, { travellerProfileRouter } from './modules/trips/trips.routes';
import { bookingsRouter, cartRouter } from './modules/bookings/bookings.routes';
import { bookingsService } from './modules/bookings/bookings.service';
import handoverRoutes from './modules/handover/handover.routes';
import chatRoutes from './modules/chat/chat.routes';
import notificationsRoutes from './modules/notifications/notifications.routes';
import { notificationsService } from './modules/notifications/notifications.service';
import {
  adminTrustRouter,
  orderReviewsRouter,
  reportsRouter,
  userReviewsRouter,
} from './modules/trust/trust.routes';
import {
  adminDisputesRouter,
  disputesRouter,
  orderDisputesRouter,
} from './modules/disputes/disputes.routes';
import { adminSupportRouter, supportRouter } from './modules/support/support.routes';
import adminOpsRoutes from './modules/admin/adminOps.routes';
import { adminPilotRouter, analyticsRouter, publicCorridorsRouter, publicPilotRouter } from './modules/pilot/pilot.routes';
import { adminAnalyticsRouter } from './modules/analytics/adminAnalytics.routes';
import { adminAiRouter, aiRouter, recommendationsRouter } from './modules/ai/ai.routes';
import { adminScaleRouter } from './modules/scale/scale.routes';
import { orderLogisticsRouter } from './modules/logistics/logistics.routes';
import { adminB2bRouter, b2bRouter } from './modules/b2b/standingOrders.routes';
import { pilotKpiService } from './modules/pilot/pilotKpi.service';
import webhooksRoutes from './modules/webhooks/webhooks.routes';
import {
  adminSettlementsRouter,
  invoicesRouter,
  payoutsRouter,
} from './modules/settlements/settlements.routes';
import { payoutService } from './modules/settlements/payout.service';
import { reconciliationService } from './modules/reconciliation/reconciliation.service';

initSentry();
validateEnv();

export function createApp() {
  const app = express();

  registerReservationSweeper(() => bookingsService.sweepExpiredReservations());
  registerPayoutExecutor(payoutId => payoutService.executePayoutTransfer(payoutId));
  registerReconciliationExecutor(triggeredBy => reconciliationService.runDailyReconciliation(triggeredBy));
  registerNotificationDispatcher(data => notificationsService.dispatchNotification(data));
  registerPilotMetricsExecutor(() => pilotKpiService.generateDailySnapshot('BLR_MYS_NH275'));

  if (ENV.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(latencyTrackerMiddleware);
  app.use(httpLogger);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'http://localhost:*', 'http://127.0.0.1:*'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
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

  // Webhooks MUST receive the raw Buffer BEFORE express.json() parses the payload
  app.use('/api/webhooks', express.raw({ type: 'application/json', limit: '512kb' }), webhooksRoutes);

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

  // Public uploaded media static mount in local storage mode
  if (ENV.STORAGE_PROVIDER !== 's3') {
    app.use(
      '/uploads/public',
      (_req: Request, res: Response, next: NextFunction) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        next();
      },
      express.static(path.resolve(__dirname, '../uploads/public'))
    );
  }

  // Domain routes
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userPrivacyRouter);
  app.use('/api/users', userRoutes);
  app.use('/api/users', userReviewsRouter);
  app.use('/api/legal', legalRouter);
  app.use('/api/corridors', publicCorridorsRouter);
  app.use('/api/pilot', publicPilotRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/recommendations', recommendationsRouter);
  app.use('/api/b2b', b2bRouter);
  app.use('/api/produce', produceRoutes);
  app.use('/api/requirements', requirementRoutes);
  app.use('/api/orders', handoverRoutes);
  app.use('/api/orders', orderLogisticsRouter);
  app.use('/api/orders', chatRoutes);
  app.use('/api/orders', orderReviewsRouter);
  app.use('/api/orders', orderDisputesRouter);
  app.use('/api/orders', orderRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/escrow', escrowRoutes);
  app.use('/api/geo', geoRoutes);
  app.use('/api/trips', tripsRoutes);
  app.use('/api/travellers', travellerProfileRouter);
  app.use('/api/cart', cartRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/media', mediaRoutes);
  app.use('/api/farmers', farmersRoutes);
  app.use('/api/fpo', fpoRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/reports', reportsRouter);
  app.use('/api/disputes', disputesRouter);
  app.use('/api/support', supportRouter);
  app.use('/api/invoices', invoicesRouter);
  app.use('/api/payouts', payoutsRouter);
  app.use('/api/admin/disputes', adminDisputesRouter);
  app.use('/api/admin/support', adminSupportRouter);
  app.use('/api/admin/pilot', adminPilotRouter);
  app.use('/api/admin/analytics', adminAnalyticsRouter);
  app.use('/api/admin/ai', adminAiRouter);
  app.use('/api/admin/scale', adminScaleRouter);
  app.use('/api/admin/b2b', adminB2bRouter);
  app.use('/api/admin', adminSettlementsRouter);
  app.use('/api/admin', adminTrustRouter);
  app.use('/api/admin', adminOpsRoutes);
  app.use('/api/admin/kyc', adminKycRoutes);
  app.use('/api/admin/audit-logs', auditRoutes);
  app.use('/api/health', healthRoutes);

  app.post('/api/admin/reservations/sweep', authenticate, authorize(['ADMIN']), async (req, res) => {
    try {
      const data = await bookingsService.sweepExpiredReservations(req);
      res.json({ success: true, message: 'Reservation sweep completed', data });
    } catch (err) {
      req.log?.error({ err }, 'Reservation sweep failed');
      res.status(500).json({ success: false, message: 'Failed to sweep expired reservations' });
    }
  });

  // Admin reconciliation job trigger via BullMQ + Redis & historical runs
  app.post('/api/admin/reconciliation/run', authenticate, authorize(['ADMIN']), async (req, res) => {
    try {
      const result = await triggerReconciliationJob();
      res.json({ success: true, message: 'Reconciliation job completed', data: result });
    } catch (err) {
      req.log?.error({ err }, 'Reconciliation job failed');
      res.status(500).json({ success: false, message: 'Failed to run reconciliation job' });
    }
  });

  app.get('/api/admin/reconciliation/runs', authenticate, authorize(['ADMIN']), async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const runs = await reconciliationService.listRecentRuns(limit);
      res.json({ success: true, data: { runs } });
    } catch (err) {
      req.log?.error({ err }, 'List reconciliation runs error');
      res.status(500).json({ success: false, message: 'Failed to fetch reconciliation runs' });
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
