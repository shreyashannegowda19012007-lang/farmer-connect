import { Router } from 'express';
import { logisticsService } from '../logistics/logistics.service';
import { webhooksService } from './webhooks.service';

const router = Router();

// Mounted BEFORE express.json() using express.raw({ type: 'application/json' })
router.post('/razorpay', async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ success: false, message: 'Webhook Content-Type must be application/json' });
    }
    const rawBody = req.body;

    const signatureHeader = String(req.headers['x-razorpay-signature'] || '');
    const eventIdHeader = req.headers['x-razorpay-event-id']
      ? String(req.headers['x-razorpay-event-id'])
      : undefined;

    const result = await webhooksService.processRazorpayWebhook({
      rawBody,
      signatureHeader,
      eventIdHeader,
      req,
    });

    res.status(200).json({ success: true, data: result });
  } catch (err: any) {
    if (err.message === 'INVALID_WEBHOOK_SIGNATURE') {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
    }
    if (err.message === 'EMPTY_BODY' || err.message === 'INVALID_JSON' || err.message === 'MISSING_EVENT_TYPE') {
      return res.status(400).json({ success: false, message: 'Malformed webhook payload' });
    }
    if (typeof err?.message === 'string' && err.message.startsWith('AMOUNT_MISMATCH')) {
      return res.status(400).json({ success: false, message: 'Webhook payment amount mismatch' });
    }
    req.log?.error({ err: err?.message }, 'Webhook processing error');
    res.status(500).json({ success: false, message: 'Webhook processing failed' });
  }
});

router.post('/logistics/:provider', async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ success: false, message: 'Webhook Content-Type must be application/json' });
    }
    const result = await logisticsService.processWebhook({
      providerParam: String(req.params.provider || 'mock'),
      rawBody: req.body,
      signatureHeader: String(req.headers['x-logistics-signature'] || ''),
      req,
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'INVALID_WEBHOOK_SIGNATURE') {
      return res.status(401).json({ success: false, message: 'Invalid logistics webhook signature' });
    }
    if (
      msg === 'EMPTY_BODY' ||
      msg === 'INVALID_JSON' ||
      msg === 'MISSING_EVENT_METADATA' ||
      msg === 'SHIPMENT_IDENTIFIER_MISSING' ||
      msg === 'INVALID_SHIPMENT_STATUS' ||
      msg === 'INVALID_COORDINATES'
    ) {
      return res.status(400).json({ success: false, message: `Malformed logistics webhook: ${msg}` });
    }
    if (msg === 'SHIPMENT_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Shipment not found for webhook' });
    }
    req.log?.error({ err: msg }, 'Logistics webhook error');
    return res.status(500).json({ success: false, message: 'Logistics webhook processing failed' });
  }
});

export default router;
