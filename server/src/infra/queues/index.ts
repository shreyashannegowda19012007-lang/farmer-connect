import { Queue, Worker, QueueEvents, Job } from 'bullmq';
import { prisma } from '../prisma';
import { ENV } from '../../config/env';
import { logger } from '../../config/logger';

export interface NotificationJobData {
  type:
    | 'ORDER_CREATED'
    | 'ORDER_STATUS_CHANGED'
    | 'OTP_DISPATCH'
    | 'KYC_SUBMITTED'
    | 'KYC_APPROVED'
    | 'KYC_REJECTED'
    | 'BOOKING_RESERVED'
    | 'HANDOVER_CONFIRMED'
    | 'ORDER_NO_SHOW';
  orderId?: string;
  status?: string;
  recipientId?: string;
  message: string;
}

export interface ReservationSweepJobData {
  reason: 'RESERVATION_TTL' | 'MANUAL_SWEEP';
  reservationId?: string;
}

export interface ReconciliationReport {
  checkedAt: string;
  totalPaymentsChecked: number;
  totalLedgerEntriesChecked: number;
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
let reconciliationEvents: QueueEvents | null = null;

export type ReservationSweeperHandler = () => Promise<{ expiredReservations: number; expiredOrders: number }>;
let reservationSweeperHandler: ReservationSweeperHandler | null = null;

export function registerReservationSweeper(handler: ReservationSweeperHandler) {
  reservationSweeperHandler = handler;
}

const activeWorkers: Worker[] = [];

export async function runReconciliationCheck(): Promise<ReconciliationReport> {
  const payments = await prisma.payment.findMany({
    where: { status: { in: ['CAPTURED', 'REFUNDED'] } },
    include: {
      order: { select: { id: true, status: true } },
      escrowEntries: true,
    },
  });

  const allLedgerEntries = await prisma.escrowLedger.findMany();
  const discrepancies: string[] = [];

  for (const payment of payments) {
    const locked = payment.escrowEntries.find(e => e.entryType === 'ESCROW_LOCKED');
    const released = payment.escrowEntries.find(e => e.entryType === 'ESCROW_RELEASED');
    const cancelled = payment.escrowEntries.find(e => e.entryType === 'ESCROW_CANCELLED');

    if (locked && locked.amount !== payment.amount) {
      discrepancies.push(`Payment ${payment.id}: locked amount ${locked.amount} !== payment amount ${payment.amount}`);
    }
    if (released && (!locked || released.amount !== locked.amount)) {
      discrepancies.push(`Payment ${payment.id}: ESCROW_RELEASED mismatch with ESCROW_LOCKED`);
    }
    if (released && payment.order.status !== 'DELIVERED' && payment.order.status !== 'PICKED_UP') {
      discrepancies.push(`Payment ${payment.id}: ESCROW_RELEASED on non-DELIVERED/PICKED_UP order ${payment.orderId}`);
    }
    if (cancelled && (!locked || cancelled.amount !== locked.amount)) {
      discrepancies.push(`Payment ${payment.id}: ESCROW_CANCELLED mismatch with ESCROW_LOCKED`);
    }
    if (payment.status === 'REFUNDED' && locked && !cancelled) {
      discrepancies.push(`Payment ${payment.id}: REFUNDED with locked escrow missing ESCROW_CANCELLED`);
    }
    if (released && cancelled) {
      discrepancies.push(`Payment ${payment.id}: both ESCROW_RELEASED and ESCROW_CANCELLED exist`);
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    totalPaymentsChecked: payments.length,
    totalLedgerEntriesChecked: allLedgerEntries.length,
    discrepancies,
    balanced: discrepancies.length === 0,
  };
}

function getOrCreateQueues() {
  if (!notificationsQueue) {
    notificationsQueue = new Queue<NotificationJobData>('notifications', { connection: queueConnection });
  }
  if (!payoutsQueue) {
    payoutsQueue = new Queue<Record<string, unknown>>('payouts', { connection: queueConnection });
  }
  if (!reconciliationQueue) {
    reconciliationQueue = new Queue<Record<string, unknown>, ReconciliationReport>('reconciliation', {
      connection: queueConnection,
    });
  }
  if (!aiJobsQueue) {
    aiJobsQueue = new Queue<Record<string, unknown>>('ai-jobs', { connection: queueConnection });
  }
  if (!reservationsQueue) {
    reservationsQueue = new Queue<ReservationSweepJobData>('reservations', { connection: queueConnection });
  }
  return { notificationsQueue, payoutsQueue, reconciliationQueue, aiJobsQueue, reservationsQueue };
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
      logger.debug({ jobId: job.id, type: job.data.type }, 'Processed notification stub job');
      return { delivered: true };
    },
    { connection: queueConnection }
  );

  const payoutWorker = new Worker(
    'payouts',
    async job => {
      logger.debug({ jobId: job.id }, 'Processed scheduled payout stub job');
      return { simulated: true };
    },
    { connection: queueConnection }
  );

  const reconciliationWorker = new Worker<Record<string, unknown>, ReconciliationReport>(
    'reconciliation',
    async () => {
      return await runReconciliationCheck();
    },
    { connection: queueConnection }
  );

  const aiWorker = new Worker(
    'ai-jobs',
    async job => {
      logger.debug({ jobId: job.id }, 'Processed AI job stub');
      return { simulated: true };
    },
    { connection: queueConnection }
  );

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

  for (const w of [notifWorker, payoutWorker, reconciliationWorker, aiWorker, reservationWorker]) {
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
  if (ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
    return;
  }
  try {
    const { notificationsQueue: q } = getOrCreateQueues();
    await q.add(data.type, data, { removeOnComplete: 50, removeOnFail: 20 });
  } catch (err: any) {
    logger.warn({ err: err?.message }, 'Failed to enqueue notification job');
  }
}

export async function triggerReconciliationJob(): Promise<{ jobId: string; report: ReconciliationReport }> {
  const { reconciliationQueue: q } = getOrCreateQueues();

  // Ensure a reconciliation worker & QueueEvents are active so BullMQ actually runs the job
  if (activeWorkers.length === 0) {
    const worker = new Worker<Record<string, unknown>, ReconciliationReport>(
      'reconciliation',
      async () => await runReconciliationCheck(),
      { connection: queueConnection }
    );
    activeWorkers.push(worker);
  }

  if (!reconciliationEvents) {
    reconciliationEvents = new QueueEvents('reconciliation', { connection: queueConnection });
    await reconciliationEvents.waitUntilReady();
  }

  const job = await q.add('manual-reconciliation', { triggeredAt: new Date().toISOString() }, { removeOnComplete: 20 });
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

  for (const q of [notificationsQueue, payoutsQueue, reconciliationQueue, aiJobsQueue, reservationsQueue]) {
    if (q) {
      await q.close().catch(() => {});
    }
  }
  notificationsQueue = null;
  payoutsQueue = null;
  reconciliationQueue = null;
  aiJobsQueue = null;
  reservationsQueue = null;
}
