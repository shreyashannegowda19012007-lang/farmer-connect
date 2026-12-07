import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { prisma } from '../../infra/prisma';
import { ENV } from '../../config/env';
import { paymentService } from './payments.service';
import { getPublicPaymentConfig } from './providers/paymentProviderFactory';
import { isNonEmptyString, isValidUUID } from '../../utils/validation';

const router = Router();

// Public non-secret payment gateway mode & commission/tax disclosure config
router.get('/config', (_req, res) => {
  res.json({ success: true, data: getPublicPaymentConfig() });
});

router.post('/', authenticate, authorize(['BUYER', 'TRAVELLER']), async (req, res) => {
  try {
    const { orderId, idempotencyKey } = req.body ?? {};
    if (!isValidUUID(orderId) || !isNonEmptyString(idempotencyKey)) {
      return res.status(400).json({ success: false, message: 'Valid orderId and idempotencyKey are required' });
    }
    if (idempotencyKey.length > 100) {
      return res.status(400).json({ success: false, message: 'Invalid idempotencyKey length' });
    }

    const payment = await paymentService.createPayment(orderId, req.user!.id, idempotencyKey, req);
    res.status(201).json({ success: true, data: { payment } });
  } catch (error: any) {
    if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
    if (error.message === 'UNAUTHORIZED_BUYER') return res.status(403).json({ success: false, message: 'Not authorized to pay for this order' });
    if (error.message === 'ORDER_CANCELLED') return res.status(400).json({ success: false, message: 'Cannot pay for a cancelled order' });
    if (error.message === 'IDEMPOTENCY_MISMATCH') return res.status(409).json({ success: false, message: 'Idempotency key mismatch with different payload' });
    if (error.message === 'CONCURRENT_PAYMENT_CONFLICT' || error.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'Concurrent payment conflict, please retry' });
    }

    req.log?.error({ err: error }, 'Payment creation error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/', authenticate, async (req, res) => {
  try {
    const whereClause =
      req.user!.role === Role.ADMIN
        ? {}
        : {
            OR: [{ buyerId: req.user!.id }, { order: { supplierId: req.user!.id } }],
          };

    const payments = await prisma.payment.findMany({
      where: whereClause,
      include: {
        order: {
          include: {
            produce: { select: { crop: true } },
            supplier: { select: { id: true, name: true } },
          },
        },
        buyer: { select: { id: true, name: true, email: true } },
        refunds: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: { payments } });
  } catch (error) {
    req.log?.error({ err: error }, 'List payments error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    const paymentId = req.params.id as string;
    if (!isValidUUID(paymentId)) {
      return res.status(400).json({ success: false, message: 'Invalid payment ID format' });
    }

    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true, refunds: true },
    });
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found' });

    if (payment.buyerId !== req.user!.id && payment.order.supplierId !== req.user!.id && req.user!.role !== Role.ADMIN) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: { payment } });
  } catch (error) {
    req.log?.error({ err: error }, 'Get payment error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Razorpay / Checkout HMAC signature verification endpoint
router.post('/:id/verify', authenticate, async (req, res) => {
  try {
    const paymentId = req.params.id as string;
    if (!isValidUUID(paymentId)) {
      return res.status(400).json({ success: false, message: 'Invalid payment ID format' });
    }
    const { providerOrderId, providerPaymentId, signature } = req.body ?? {};
    if (!isNonEmptyString(providerPaymentId) || !isNonEmptyString(signature)) {
      return res.status(400).json({ success: false, message: 'providerPaymentId and signature are required' });
    }

    const payment = await paymentService.verifyCheckoutPayment(
      paymentId,
      req.user!.id,
      {
        providerOrderId: typeof providerOrderId === 'string' ? providerOrderId : undefined,
        providerPaymentId,
        signature,
      },
      req
    );
    res.json({ success: true, message: 'Payment verified and captured', data: { payment } });
  } catch (error: any) {
    if (error.message === 'PAYMENT_NOT_FOUND') return res.status(404).json({ success: false, message: 'Payment not found' });
    if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (error.message === 'ORDER_CANCELLED') return res.status(400).json({ success: false, message: 'Order was cancelled' });
    if (error.message === 'PAYMENT_ALREADY_PROCESSED') return res.status(400).json({ success: false, message: 'Payment already finalized' });
    if (error.message === 'PROVIDER_ORDER_MISMATCH' || error.message === 'INVALID_PAYMENT_SIGNATURE') {
      return res.status(401).json({ success: false, message: 'Invalid checkout payment signature' });
    }

    req.log?.error({ err: error }, 'Checkout verification error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/:id/simulate', authenticate, async (req, res) => {
  try {
    const cfg = getPublicPaymentConfig();
    if (
      ENV.NODE_ENV === 'production' ||
      process.env.NODE_ENV === 'production' ||
      (cfg.provider === 'razorpay' && cfg.mode === 'LIVE')
    ) {
      return res.status(403).json({
        success: false,
        message: 'Simulation endpoint is disabled in production / live gateway mode',
      });
    }

    const paymentId = req.params.id as string;
    if (!isValidUUID(paymentId)) {
      return res.status(400).json({ success: false, message: 'Invalid payment ID format' });
    }

    const { success } = req.body ?? {};
    if (typeof success !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Boolean success parameter is required' });
    }

    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found' });

    if (payment.buyerId !== req.user!.id && req.user!.role !== Role.ADMIN) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const updatedPayment = await paymentService.simulatePaymentResult(paymentId, success, req);
    res.json({ success: true, message: 'Simulation complete', data: { payment: updatedPayment } });
  } catch (error: any) {
    if (error.message === 'PAYMENT_NOT_FOUND') return res.status(404).json({ success: false, message: 'Payment not found' });
    if (error.message === 'ORDER_CANCELLED') return res.status(400).json({ success: false, message: 'Cannot simulate payment for a cancelled order' });
    if (error.message === 'PAYMENT_ALREADY_PROCESSED') return res.status(400).json({ success: false, message: 'Payment already completed or finalized' });

    req.log?.error({ err: error }, 'Simulation error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
