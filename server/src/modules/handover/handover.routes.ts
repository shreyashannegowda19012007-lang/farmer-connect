import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { isValidUUID } from '../../utils/validation';
import { handoverService } from './handover.service';

const router = Router();

// GET /api/orders/:id/handover — owning TRAVELLER or ADMIN views OTP + QR token
router.get('/:id/handover', authenticate, authorize(['TRAVELLER', 'ADMIN']), async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) return res.status(400).json({ success: false, message: 'Invalid order ID format' });

    const handover = await handoverService.getTravellerHandoverPass(orderId, req.user!.id, req.user!.role, req);
    return res.json({ success: true, data: { handover } });
  } catch (error: any) {
    if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
    if (error.message === 'NOT_ROUTE_PICKUP_ORDER') return res.status(400).json({ success: false, message: 'Handover pass applies only to route-pickup orders' });
    if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    req.log?.error({ err: error }, 'Get handover pass error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/orders/:id/handover/confirm — FARMER, FPO, or ADMIN verifies Traveller OTP or QR token
router.post('/:id/handover/confirm', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) return res.status(400).json({ success: false, message: 'Invalid order ID format' });

    const { otp, qrToken, lat, lng, notes } = req.body ?? {};
    const order = await handoverService.confirmHandover(
      orderId,
      req.user!.id,
      req.user!.role,
      { otp, qrToken, lat, lng, notes },
      req
    );
    return res.json({ success: true, message: 'Pickup handover confirmed cleanly', data: { order } });
  } catch (error: any) {
    if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
    if (error.message === 'NOT_ROUTE_PICKUP_ORDER') return res.status(400).json({ success: false, message: 'Order is not a route-pickup booking' });
    if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (error.message === 'INVALID_HANDOVER_STATE') return res.status(400).json({ success: false, message: 'Order must be CONFIRMED or READY_FOR_PICKUP to confirm handover' });
    if (error.message === 'HANDOVER_NOT_INITIALIZED') return res.status(400).json({ success: false, message: 'Handover credentials not generated for this order yet' });
    if (error.message === 'HANDOVER_ALREADY_VERIFIED') return res.status(409).json({ success: false, message: 'Handover was already verified' });
    if (error.message === 'HANDOVER_EXPIRED') return res.status(400).json({ success: false, message: 'Handover OTP has expired' });
    if (error.message === 'HANDOVER_LOCKED') return res.status(429).json({ success: false, message: 'Maximum handover verification attempts reached' });
    if (error.message === 'INVALID_HANDOVER_CREDENTIALS') return res.status(400).json({ success: false, message: 'Invalid handover OTP or QR token' });
    if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
    }
    req.log?.error({ err: error }, 'Confirm handover error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/orders/:id/no-show — FARMER, FPO, or ADMIN marks NO_SHOW after pickupWindowEnd
router.post('/:id/no-show', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) return res.status(400).json({ success: false, message: 'Invalid order ID format' });

    const { forceAfterWindow, reason } = req.body ?? {};
    const order = await handoverService.markNoShow(
      orderId,
      req.user!.id,
      req.user!.role,
      { forceAfterWindow, reason },
      req
    );
    return res.json({ success: true, message: 'Order marked NO_SHOW cleanly', data: { order } });
  } catch (error: any) {
    if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
    if (error.message === 'NOT_ROUTE_PICKUP_ORDER') return res.status(400).json({ success: false, message: 'No-show applies only to route-pickup bookings' });
    if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (error.message === 'INVALID_NO_SHOW_STATE') return res.status(400).json({ success: false, message: 'Order must be CONFIRMED or READY_FOR_PICKUP to mark NO_SHOW' });
    if (error.message === 'BEFORE_PICKUP_WINDOW_END') return res.status(400).json({ success: false, message: 'Cannot mark NO_SHOW before pickup window closes' });
    req.log?.error({ err: error }, 'No-show order error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
