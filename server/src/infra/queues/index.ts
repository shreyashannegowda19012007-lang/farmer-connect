import { Queue, Worker, QueueEvents, Job } from 'bullmq';
import { ENV } from '../../config/env';
import { logger } from '../../config/logger';

export type NotificationEventType =
  | 'ORDER_CREATED'
  | 'ORDER_STATUS_CHANGED'
  | 'OTP_DISPATCH'
  | 'KYC_SUBMITTED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'BOOKING_RESERVED'
  | 'PICKUP_SLOT_REMINDER'
  | 'READY_FOR_PICKUP'
  | 'HANDOVER_CONFIRMED'
  | 'ORDER_NO_SHOW'
  | 'PAYMENT_CAPTURED'
  | 'PAYOUT_TRANSFERRED'
  | 'PAYOUT_HELD'
  | 'REFUND_PROCESSED'
  | 'ORDER_CHAT_MESSAGE'
  | 'DISPUTE_OPENED'
  | 'DISPUTE_RESOLVED'
  | 'SUPPORT_TICKET_UPDATED'
  | 'PERSONALISED_RECOMMENDATION';

export interface NotificationJobData {
  type: NotificationEventType;
  orderId?: string;
  status?: string;
  recipientId?: string;
  title?: string;
  message: string;
  payload?: Record<string, unknown>;
}

export interface ReservationSweepJobData {
  reason: 'RESERVATION_TTL' | 'MANUAL_SWEEP';
  reservationId?: string;
}

export interface ReconciliationReport {
  runId?: string;
  checkedAt: string;
  status?: string;
  totalPaymentsChecked: number;
  totalLedgerEntriesChecked: number;
  checkedPayoutsCount?: number;
  checkedRefundsCount?: number;
  totalCapturedPaise?: number;
  totalEscrowLockedPaise?: number;
  totalEscrowReleasedPaise?: number;
  totalRefundedPaise?: number;
  totalPayoutsPaise?: number;
  discrepancyPaise?: number;
  discrepancies: string[];
  balanced: boolean;
}

const queueConnection = {
  url: ENV.REDIS_URL,
  maxRetriesPerRequest: null as null,
};

let notificationsQueue: Queue<NotificationJobData> | null = null;
let payoutsQueue: Queue<Record<string, unknown>> | null = null;
let reconciliationQueue: Queue<Record<string, unknown>, ReconciliationReport> | null = null;
let aiJobsQueue: Queue<Record<string, unknown>> | null = null;
let reservationsQueue: Queue<ReservationSweepJobData> | null = null;
let pilotMetricsQueue: Queue<Record<string, unknown>> | null = null;
let standingOrdersQueue: Queue<Record<string, unknown>> | null = null;
let reconciliationEvents: QueueEvents | null = null;

export type ReservationSweeperHandler = () => Promise<{ expiredReservations: number; expiredOrders: number }>;
export type PayoutExecutorHandler = (payoutId: string) => Promise<unknown>;
export type ReconciliationExecutorHandler = (triggeredBy: string) => Promise<ReconciliationReport>;
export type NotificationDispatcherHandler = (data: NotificationJobData) => Promise<unknown>;
export type PilotMetricsExecutorHandler = () => Promise<unknown>;

let reservationSweeperHandler: ReservationSweeperHandler | null = null;
let payoutExecutorHandler: PayoutExecutorHandler | null = null;
let reconciliationExecutorHandler: ReconciliationExecutorHandler | null = null;
let notificationDispatcherHandler: NotificationDispatcherHandler | null = null;
let pilotMetricsExecutorHandler: PilotMetricsExecutorHandler | null = null;

export function registerReservationSweeper(handler: ReservationSweeperHandler) {
  reservationSweeperHandler = handler;
}

export function registerPayoutExecutor(handler: PayoutExecutorHandler) {
  payoutExecutorHandler = handler;
}

export function registerReconciliationExecutor(handler: ReconciliationExecutorHandler) {
  reconciliationExecutorHandler = handler;
}

export function registerNotificationDispatcher(handler: NotificationDispatcherHandler) {
  notificationDispatcherHandler = handler;
}

export function registerPilotMetricsExecutor(handler: PilotMetricsExecutorHandler) {
  pilotMetricsExecutorHandler = handler;
}

const activeWorkers: Worker[] = [];

export async function runReconciliationCheck(triggeredBy = 'MANUAL'): Promise<ReconciliationReport> {
  if (reconciliationExecutorHandler) {
    return await reconciliationExecutorHandler(triggeredBy);
  }
  const { reconciliationService } = await import('../../modules/reconciliation/reconciliation.service');
  return await reconciliationService.runDailyReconciliation(triggeredBy);
}

const defaultJobOptions = {
  removeOnComplete: { count: 500, age: 86_400 },
  removeOnFail: { count: 1000, age: 604_800 },
};

function getOrCreateQueues() {
  if (!notificationsQueue) {
    notificationsQueue = new Queue<NotificationJobData>('notifications', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!payoutsQueue) {
    payoutsQueue = new Queue<Record<string, unknown>>('payouts', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!reconciliationQueue) {
    reconciliationQueue = new Queue<Record<string, unknown>, ReconciliationReport>('reconciliation', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!aiJobsQueue) {
    aiJobsQueue = new Queue<Record<string, unknown>>('ai-jobs', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!reservationsQueue) {
    reservationsQueue = new Queue<ReservationSweepJobData>('reservations', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!pilotMetricsQueue) {
    pilotMetricsQueue = new Queue<Record<string, unknown>>('pilot-metrics', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  if (!standingOrdersQueue) {
    standingOrdersQueue = new Queue<Record<string, unknown>>('standing-orders', {
      connection: queueConnection,
      defaultJobOptions,
    });
  }
  return {
    notificationsQueue,
    payoutsQueue,
    reconciliationQueue,
    aiJobsQueue,
    reservationsQueue,
    pilotMetricsQueue,
    standingOrdersQueue,
  };
}

export function startWorkers(): void {
  if (ENV.DISABLE_WORKERS || process.env.DISABLE_WORKERS === 'true') {
    return;
  }
  if (activeWorkers.length > 0) return;

  getOrCreateQueues();

  const notifWorker = new Worker<NotificationJobData>(
    'notifications',
    async (job: Job<NotificationJobData>) => {
      logger.debug({ jobId: job.id, type: job.data.type }, 'Processing notification job');
      if (notificationDispatcherHandler && job.data.recipientId) {
        return await notificationDispatcherHandler(job.data);
      }
      return { delivered: true };
    },
    { connection: queueConnection }
  );

  const payoutWorker = new Worker(
    'payouts',
    async job => {
      const payoutId = typeof job.data?.payoutId === 'string' ? job.data.payoutId : '';
      logger.debug({ jobId: job.id, payoutId }, 'Processing scheduled farmer payout job');
      if (payoutId && payoutExecutorHandler) {
        return await payoutExecutorHandler(payoutId);
      }
      return { skipped: true };
    },
    { connection: queueConnection }
  );

  const reconciliationWorker = new Worker<Record<string, unknown>, ReconciliationReport>(
    'reconciliation',
    async job => {
      const triggeredBy =
        typeof job.data?.triggeredBy === 'string' ? job.data.triggeredBy : 'SCHEDULED_DAILY';
      return await runReconciliationCheck(triggeredBy);
    },
    { connection: queueConnection }
  );

  // Schedule daily repeatable reconciliation job at 02:00 IST (20:30 UTC)
  getOrCreateQueues()
    .reconciliationQueue.upsertJobScheduler(
      'daily-reconciliation',
      { pattern: '0 2 * * *', tz: 'Asia/Kolkata' },
      { name: 'daily-reconciliation', data: { triggeredBy: 'SCHEDULED_DAILY' } }
    )
    .catch(err => {
      logger.warn({ err: err?.message }, 'Failed to register repeatable reconciliation cron');
    });

  const aiWorker = new Worker(
    'ai-jobs',
    async job => {
      if (job.data?.jobType === 'recommendation_dispatch') {
        const { recommendationsService } = await import('../../modules/ai/recommendations/recommendations.service');
        return await recommendationsService.dispatchBatchDigests();
      }
      if (job.data?.jobType === 'warehouse_export') {
        const { analyticsDashboardService } = await import('../../modules/analytics/analyticsDashboard.service');
        const exported = await analyticsDashboardService.exportWarehouseData({
          table: 'events',
          format: 'ndjson',
        });
        return { table: 'events', rowCount: exported.rowCount };
      }
      logger.debug({ jobId: job.id }, 'Processed AI job');
      return { processed: true };
    },
    { connection: queueConnection }
  );

  getOrCreateQueues()
    .aiJobsQueue.upsertJobScheduler(
      'daily-warehouse-export-summary',
      { pattern: '0 3 * * *', tz: 'Asia/Kolkata' },
      { name: 'daily-warehouse-export-summary', data: { jobType: 'warehouse_export' } }
    )
    .catch(err => {
      logger.warn({ err: err?.message }, 'Failed to register repeatable warehouse summary cron');
    });

  const reservationWorker = new Worker<ReservationSweepJobData>(
    'reservations',
    async job => {
      logger.debug({ jobId: job.id, reason: job.data.reason }, 'Running reservation expiry sweep');
      if (reservationSweeperHandler) {
        return await reservationSweeperHandler();
      }
      return { expiredReservations: 0, expiredOrders: 0 };
    },
    { connection: queueConnection }
  );

  const pilotMetricsWorker = new Worker(
    'pilot-metrics',
    async () => {
      if (pilotMetricsExecutorHandler) {
        return await pilotMetricsExecutorHandler();
      }
      const { pilotKpiService } = await import('../../modules/pilot/pilotKpi.service');
      return await pilotKpiService.generateDailySnapshot('BLR_MYS_NH275');
    },
    { connection: queueConnection }
  );

  getOrCreateQueues()
    .pilotMetricsQueue.upsertJobScheduler(
      'daily-pilot-kpi-snapshot',
      { pattern: '30 2 * * *', tz: 'Asia/Kolkata' },
      { name: 'daily-pilot-kpi-snapshot', data: { corridorCode: 'BLR_MYS_NH275' } }
    )
    .catch(err => {
      logger.warn({ err: err?.message }, 'Failed to register repeatable pilot metrics cron');
    });

  const standingOrdersWorker = new Worker(
    'standing-orders',
    async () => {
      const { standingOrdersService } = await import('../../modules/b2b/standingOrders.service');
      return await standingOrdersService.runDueStandingOrders();
    },
    { connection: queueConnection }
  );

  getOrCreateQueues()
    .standingOrdersQueue.upsertJobScheduler(
      'hourly-b2b-standing-orders',
      { pattern: '0 * * * *', tz: 'Asia/Kolkata' },
      { name: 'hourly-b2b-standing-orders', data: { triggeredBy: 'SCHEDULED_HOURLY' } }
    )
    .catch(err => {
      logger.warn({ err: err?.message }, 'Failed to register repeatable standing-orders cron');
    });

  for (const w of [
    notifWorker,
    payoutWorker,
    reconciliationWorker,
    aiWorker,
    reservationWorker,
    pilotMetricsWorker,
    standingOrdersWorker,
  ]) {
    w.on('error', err => {
      logger.warn({ err: err.message }, 'BullMQ worker error');
    });
    activeWorkers.push(w);
  }
}

export async function scheduleReservationExpiry(reservationId: string, delayMs: number): Promise<void> {
  if (ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
    return;
  }
  try {
    const { reservationsQueue: q } = getOrCreateQueues();
    await q.add(
      'expire-reservation',
      { reason: 'RESERVATION_TTL', reservationId },
      { delay: Math.max(1000, delayMs), removeOnComplete: 50, removeOnFail: 20 }
    );
  } catch (err: any) {
    logger.warn({ err: err?.message }, 'Failed to schedule reservation expiry job');
  }
}

export async function enqueueNotification(data: NotificationJobData): Promise<void> {
  if (
    ENV.NODE_ENV === 'test' ||
    process.env.NODE_ENV === 'test' ||
    ENV.DISABLE_WORKERS ||
    process.env.DISABLE_WORKERS === 'true'
  ) {
    if (notificationDispatcherHandler && data.recipientId) {
      try {
        await notificationDispatcherHandler(data);
      } catch (err: any) {
        logger.warn({ err: err?.message, type: data.type }, 'Inline notification dispatch failed');
      }
    }
    return;
  }
  try {
    const { notificationsQueue: q } = getOrCreateQueues();
    await q.add(data.type, data, { removeOnComplete: 50, removeOnFail: 20 });
  } catch (err: any) {
    logger.warn({ err: err?.message }, 'Failed to enqueue notification job');
  }
}

export async function enqueuePayoutTransfer(payoutId: string): Promise<void> {
  if (ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
    return;
  }
  try {
    const { payoutsQueue: q } = getOrCreateQueues();
    await q.add(
      'execute-payout',
      { payoutId },
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 50,
        removeOnFail: 50,
      }
    );
  } catch (err: any) {
    logger.warn({ err: err?.message }, 'Failed to enqueue farmer payout transfer job');
  }
}

export async function triggerReconciliationJob(): Promise<{ jobId: string; report: ReconciliationReport }> {
  const { reconciliationQueue: q } = getOrCreateQueues();

  // Ensure a reconciliation worker & QueueEvents are active so BullMQ actually runs the job
  if (activeWorkers.length === 0) {
    const worker = new Worker<Record<string, unknown>, ReconciliationReport>(
      'reconciliation',
      async job =>
        await runReconciliationCheck(
          typeof job.data?.triggeredBy === 'string' ? job.data.triggeredBy : 'MANUAL_API'
        ),
      { connection: queueConnection }
    );
    activeWorkers.push(worker);
  }

  if (!reconciliationEvents) {
    reconciliationEvents = new QueueEvents('reconciliation', { connection: queueConnection });
    await reconciliationEvents.waitUntilReady();
  }

  const job = await q.add(
    'manual-reconciliation',
    { triggeredAt: new Date().toISOString(), triggeredBy: 'MANUAL_API' },
    { removeOnComplete: 20 }
  );
  const report = await job.waitUntilFinished(reconciliationEvents, 10_000);
  return {
    jobId: String(job.id),
    report,
  };
}

export async function closeQueues(): Promise<void> {
  await Promise.all(activeWorkers.map(w => w.close().catch(() => {})));
  activeWorkers.length = 0;

  if (reconciliationEvents) {
    await reconciliationEvents.close().catch(() => {});
    reconciliationEvents = null;
  }

  for (const q of [
    notificationsQueue,
    payoutsQueue,
    reconciliationQueue,
    aiJobsQueue,
    reservationsQueue,
    pilotMetricsQueue,
    standingOrdersQueue,
  ]) {
    if (q) {
      await q.close().catch(() => {});
    }
  }
  notificationsQueue = null;
  payoutsQueue = null;
  reconciliationQueue = null;
  aiJobsQueue = null;
  reservationsQueue = null;
  pilotMetricsQueue = null;
  standingOrdersQueue = null;
}

export async function getQueueDepths(): Promise<
  Array<{ name: string; waiting: number; active: number; delayed: number; failed: number }>
> {
  const queueNames = [
    'notifications',
    'payouts',
    'reconciliation',
    'reservations',
    'pilot-metrics',
    'ai-jobs',
    'standing-orders',
  ] as const;

  try {
    const qs = getOrCreateQueues();
    const map: Record<string, Queue<any>> = {
      notifications: qs.notificationsQueue,
      payouts: qs.payoutsQueue,
      reconciliation: qs.reconciliationQueue,
      reservations: qs.reservationsQueue,
      'pilot-metrics': qs.pilotMetricsQueue,
      'ai-jobs': qs.aiJobsQueue,
      'standing-orders': qs.standingOrdersQueue,
    };
    const results = await Promise.all(
      queueNames.map(async name => {
        try {
          const counts = await Promise.race([
            map[name].getJobCounts('wait', 'active', 'delayed', 'failed'),
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
          ]);
          return {
            name,
            waiting: counts.wait ?? 0,
            active: counts.active ?? 0,
            delayed: counts.delayed ?? 0,
            failed: counts.failed ?? 0,
          };
        } catch {
          return { name, waiting: 0, active: 0, delayed: 0, failed: 0 };
        }
      })
    );
    return results;
  } catch {
    return queueNames.map(name => ({ name, waiting: 0, active: 0, delayed: 0, failed: 0 }));
  }
}
