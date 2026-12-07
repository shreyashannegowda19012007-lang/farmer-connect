import { Router } from 'express';
import { PayoutStatus, RefundReason } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { isValidUUID } from '../../utils/validation';
import { getPublicPaymentConfig } from '../payments/providers/paymentProviderFactory';
import { invoiceService } from './invoice.service';
import { payoutService } from './payout.service';
import { refundService } from './refund.service';

export const invoicesRouter = Router();
export const payoutsRouter = Router();
export const adminSettlementsRouter = Router();

// GET /api/invoices/mine — Buyer, Traveller, Farmer, FPO, or Admin views own invoices
invoicesRouter.get('/mine', authenticate, async (req, res) => {
  try {
    const invoices = await invoiceService.listMyInvoices(req.user!.id, req.user!.role);
    res.json({ success: true, data: { invoices } });
  } catch (err) {
    req.log?.error({ err }, 'List invoices error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/invoices/:id — Authorized invoice JSON
invoicesRouter.get('/:id', authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    if (!isValidUUID(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invoice ID format' });
    }
    const invoice = await invoiceService.getInvoiceAuthorized(id, req.user!.id, req.user!.role);
    res.json({ success: true, data: { invoice } });
  } catch (err: any) {
    if (err.message === 'INVOICE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Invoice not found' });
    if (err.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    req.log?.error({ err }, 'Get invoice error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/invoices/:id/download — Printable HTML tax invoice with Simulation/Test-Mode disclosure
invoicesRouter.get('/:id/download', authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    if (!isValidUUID(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invoice ID format' });
    }
    const invoice = await invoiceService.getInvoiceAuthorized(id, req.user!.id, req.user!.role);
    const config = getPublicPaymentConfig();
    const html = invoiceService.renderInvoiceHtml(invoice, config.mode);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoiceNumber}.html"`);
    res.send(html);
  } catch (err: any) {
    if (err.message === 'INVOICE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Invoice not found' });
    if (err.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    req.log?.error({ err }, 'Download invoice error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/payouts/mine — Farmer or FPO views own payouts (Admin sees all)
payoutsRouter.get('/mine', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const payouts = await payoutService.listMyPayouts(req.user!.id, req.user!.role);
    res.json({ success: true, data: { payouts } });
  } catch (err) {
    req.log?.error({ err }, 'List my payouts error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Admin Payouts Management
adminSettlementsRouter.get('/payouts', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus && Object.values(PayoutStatus).includes(rawStatus as PayoutStatus)
        ? (rawStatus as PayoutStatus)
        : undefined;
    if (rawStatus && !status) {
      return res.status(400).json({ success: false, message: 'Invalid payout status filter' });
    }
    const payouts = await payoutService.listAdminPayouts(status);
    res.json({ success: true, data: { payouts } });
  } catch (err) {
    req.log?.error({ err }, 'Admin list payouts error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

adminSettlementsRouter.post('/payouts/:id/retry', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const payoutId = req.params.id as string;
    if (!isValidUUID(payoutId)) {
      return res.status(400).json({ success: false, message: 'Invalid payout ID format' });
    }
    const payout = await payoutService.executePayoutTransfer(payoutId, req.user!.id, req.user!.role, req);
    res.json({ success: true, message: 'Payout transfer processed', data: { payout } });
  } catch (err: any) {
    if (err.message === 'PAYOUT_NOT_FOUND') return res.status(404).json({ success: false, message: 'Payout not found' });
    if (err.message === 'PAYOUT_REVERSED') return res.status(409).json({ success: false, message: 'Reversed payout cannot be retried' });
    if (err.message === 'ORDER_NOT_COMPLETED') return res.status(400).json({ success: false, message: 'Order must be DELIVERED or PICKED_UP before transfer' });
    req.log?.error({ err }, 'Retry payout error');
    res.status(500).json({ success: false, message: 'Failed to process payout retry' });
  }
});

// Admin Dispute / Manual Refund
adminSettlementsRouter.post('/orders/:id/refund', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }
    const { amountPaise, reason, notes, idempotencyKey } = req.body ?? {};
    const parsedReason =
      reason && Object.values(RefundReason).includes(reason as RefundReason)
        ? (reason as RefundReason)
        : RefundReason.DISPUTE_RESOLUTION;

    const refund = await refundService.initiateAdminDisputeRefund(
      orderId,
      req.user!.id,
      {
        amountPaise: amountPaise !== undefined ? Number(amountPaise) : undefined,
        reason: parsedReason,
        notes: String(notes || ''),
        idempotencyKey: String(idempotencyKey || ''),
      },
      req
    );
    res.status(201).json({ success: true, message: 'Refund processed', data: { refund } });
  } catch (err: any) {
    if (err.message === 'PAYMENT_NOT_FOUND') return res.status(404).json({ success: false, message: 'Payment not found for order' });
    if (err.message === 'PAYMENT_NOT_REFUNDABLE') return res.status(400).json({ success: false, message: 'Order has no CAPTURED payment eligible for refund' });
    if (err.message === 'PAYMENT_ALREADY_FULLY_REFUNDED') return res.status(409).json({ success: false, message: 'Payment has already been fully refunded' });
    if (err.message === 'OVER_REFUND_EXCEEDS_REMAINING') return res.status(400).json({ success: false, message: 'Requested refund exceeds remaining captured balance' });
    if (err.message === 'PAYOUT_ALREADY_TRANSFERRED') return res.status(409).json({ success: false, message: 'Farmer payout already transferred — manual adjustment required' });
    if (err.message === 'ESCROW_ALREADY_RELEASED') return res.status(409).json({ success: false, message: 'Escrow has already been released to supplier payout' });
    if (err.message === 'IDEMPOTENCY_MISMATCH') return res.status(409).json({ success: false, message: 'Idempotency key used on a different order' });
    if (typeof err?.message === 'string' && err.message.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: err.message.slice('VALIDATION:'.length) });
    }
    req.log?.error({ err }, 'Admin order refund error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Admin Settlement Batches
adminSettlementsRouter.post('/settlements/generate', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const { periodStart, periodEnd } = req.body ?? {};
    const start = periodStart ? new Date(String(periodStart)) : undefined;
    const end = periodEnd ? new Date(String(periodEnd)) : undefined;
    if ((start && isNaN(start.getTime())) || (end && isNaN(end.getTime()))) {
      return res.status(400).json({ success: false, message: 'Invalid period date format' });
    }
    const batch = await payoutService.generateSettlementBatch(
      req.user!.id,
      { periodStart: start, periodEnd: end },
      req
    );
    res.status(201).json({ success: true, message: 'Settlement batch generated', data: { batch } });
  } catch (err: any) {
    if (err.message === 'NO_ELIGIBLE_PAYOUTS') {
      return res.status(400).json({ success: false, message: 'No unbatched payouts available to settle' });
    }
    req.log?.error({ err }, 'Generate settlement batch error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

adminSettlementsRouter.get('/settlements', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const settlements = await payoutService.listSettlementBatches();
    res.json({ success: true, data: { settlements } });
  } catch (err) {
    req.log?.error({ err }, 'List settlement batches error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

adminSettlementsRouter.get('/settlements/:id/export', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const batchId = req.params.id as string;
    if (!isValidUUID(batchId)) {
      return res.status(400).json({ success: false, message: 'Invalid settlement batch ID format' });
    }
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const exported = await payoutService.exportSettlementBatch(batchId, format);
    if (format === 'csv') {
      res.setHeader('Content-Type', exported.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      return res.send(exported.body);
    }
    res.json({ success: true, data: { settlement: exported.body } });
  } catch (err: any) {
    if (err.message === 'SETTLEMENT_NOT_FOUND') return res.status(404).json({ success: false, message: 'Settlement batch not found' });
    req.log?.error({ err }, 'Export settlement batch error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});
