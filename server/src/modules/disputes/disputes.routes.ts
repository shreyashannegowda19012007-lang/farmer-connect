import { Router } from 'express';
import { DisputeReason, DisputeStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { disputesService } from './disputes.service';

export const orderDisputesRouter = Router();
export const disputesRouter = Router();
export const adminDisputesRouter = Router();

function mapDisputeError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (msg === 'ORDER_NOT_FOUND' || msg === 'DISPUTE_NOT_FOUND' || msg === 'PAYMENT_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'Dispute or related order/payment not found' });
  }
  if (msg === 'FORBIDDEN') {
    return res.status(403).json({ success: false, message: 'Forbidden for this order or dispute' });
  }
  if (
    msg === 'ACTIVE_DISPUTE_EXISTS' ||
    msg === 'DISPUTE_ALREADY_RESOLVED' ||
    msg === 'PAYOUT_ALREADY_TRANSFERRED' ||
    msg === 'PAYMENT_NOT_REFUNDABLE' ||
    msg === 'PAYMENT_ALREADY_FULLY_REFUNDED'
  ) {
    return res.status(409).json({ success: false, code: msg, message: msg.replace(/_/g, ' ') });
  }
  if (msg === 'OVER_REFUND_EXCEEDS_REMAINING') {
    return res.status(400).json({ success: false, message: 'Refund exceeds remaining captured payment balance' });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

orderDisputesRouter.use(authenticate);
orderDisputesRouter.post('/:orderId/disputes', async (req, res) => {
  try {
    const dispute = await disputesService.openDispute(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role,
      {
        reason: String(req.body?.reason || '').toUpperCase() as DisputeReason,
        description: req.body?.description,
        requestedRefundPaise:
          req.body?.requestedRefundPaise !== undefined && req.body?.requestedRefundPaise !== null
            ? Number(req.body.requestedRefundPaise)
            : undefined,
        evidenceUrls: req.body?.evidenceUrls,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: 'Dispute opened and linked scheduled payout held pending review',
      data: { dispute },
    });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to open dispute');
  }
});

disputesRouter.use(authenticate);
disputesRouter.get('/mine', async (req, res) => {
  try {
    const disputes = await disputesService.listMine(req.user!.id, req.user!.role);
    return res.json({ success: true, data: { disputes } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to list disputes');
  }
});

disputesRouter.get('/:id', async (req, res) => {
  try {
    const dispute = await disputesService.getById(String(req.params.id), req.user!.id, req.user!.role);
    return res.json({ success: true, data: { dispute } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to fetch dispute');
  }
});

disputesRouter.post('/:id/evidence', async (req, res) => {
  try {
    const dispute = await disputesService.addEvidence(
      String(req.params.id),
      req.user!.id,
      req.user!.role,
      {
        evidenceUrls: req.body?.evidenceUrls,
        note: req.body?.note,
      },
      req
    );
    return res.json({ success: true, message: 'Evidence added to dispute', data: { dispute } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to add evidence');
  }
});

adminDisputesRouter.use(authenticate, authorize(['ADMIN']));
adminDisputesRouter.get('/', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus && Object.values(DisputeStatus).includes(rawStatus as DisputeStatus)
        ? (rawStatus as DisputeStatus)
        : undefined;
    const disputes = await disputesService.listAdmin({
      status,
      assignedAdminId: typeof req.query.assignedAdminId === 'string' ? req.query.assignedAdminId : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    return res.json({ success: true, data: { disputes } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to load admin dispute queue');
  }
});

adminDisputesRouter.patch('/:id/assign', async (req, res) => {
  try {
    const dispute = await disputesService.assignAdmin(
      String(req.params.id),
      req.user!.id,
      typeof req.body?.assignedAdminId === 'string' ? req.body.assignedAdminId : undefined,
      req
    );
    return res.json({ success: true, message: 'Dispute assigned', data: { dispute } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to assign dispute');
  }
});

adminDisputesRouter.post('/:id/notes', async (req, res) => {
  try {
    const rawNext = typeof req.body?.nextStatus === 'string' ? req.body.nextStatus.toUpperCase() : undefined;
    const dispute = await disputesService.addAdminNote(
      String(req.params.id),
      req.user!.id,
      {
        note: req.body?.note,
        isInternal: Boolean(req.body?.isInternal),
        nextStatus:
          rawNext && Object.values(DisputeStatus).includes(rawNext as DisputeStatus)
            ? (rawNext as DisputeStatus)
            : undefined,
      },
      req
    );
    return res.json({ success: true, message: 'Timeline note recorded', data: { dispute } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to add dispute note');
  }
});

adminDisputesRouter.post('/:id/resolve', async (req, res) => {
  try {
    const dispute = await disputesService.resolveDispute(
      String(req.params.id),
      req.user!.id,
      {
        resolution: String(req.body?.resolution || '').toUpperCase() as DisputeStatus,
        refundAmountPaise:
          req.body?.refundAmountPaise !== undefined && req.body?.refundAmountPaise !== null
            ? Number(req.body.refundAmountPaise)
            : undefined,
        resolutionNotes: req.body?.resolutionNotes,
        releasePayoutNow: Boolean(req.body?.releasePayoutNow),
      },
      req
    );
    return res.json({ success: true, message: 'Dispute resolved and financial adjustments applied', data: { dispute } });
  } catch (err) {
    return mapDisputeError(res, err, 'Failed to resolve dispute');
  }
});
