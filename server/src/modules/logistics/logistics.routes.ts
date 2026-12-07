import { Router } from 'express';
import { ShipmentStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { isValidUUID } from '../../utils/validation';
import { logisticsService } from './logistics.service';

export const orderLogisticsRouter = Router();

orderLogisticsRouter.post(
  '/:orderId/shipment',
  authenticate,
  authorize(['FARMER', 'FPO', 'ADMIN']),
  async (req, res) => {
    try {
      const orderId = req.params.orderId as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid orderId format' });
      }
      const result = await logisticsService.dispatchShipment(
        orderId,
        req.user!.id,
        req.user!.role,
        typeof req.body?.provider === 'string' ? req.body.provider : undefined,
        req
      );
      return res.status(201).json({
        success: true,
        message: 'Logistics shipment dispatched',
        data: result,
      });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (msg === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (msg === 'SHIPMENT_ALREADY_EXISTS') {
        return res.status(409).json({ success: false, message: 'Shipment already dispatched for this order' });
      }
      if (msg.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
      }
      req.log?.error({ err }, 'Dispatch shipment error');
      return res.status(500).json({ success: false, message: 'Failed to dispatch shipment' });
    }
  }
);

orderLogisticsRouter.get('/:orderId/shipment', authenticate, async (req, res) => {
  try {
    const orderId = req.params.orderId as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid orderId format' });
    }
    const result = await logisticsService.getOrderShipment(orderId, req.user!.id, req.user!.role);
    return res.json({ success: true, data: result });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'ORDER_NOT_FOUND' || msg === 'SHIPMENT_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Shipment not found' });
    }
    if (msg === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    req.log?.error({ err }, 'Get shipment error');
    return res.status(500).json({ success: false, message: 'Failed to fetch shipment' });
  }
});

orderLogisticsRouter.post(
  '/:orderId/shipment/ping',
  authenticate,
  authorize(['FARMER', 'FPO', 'ADMIN']),
  async (req, res) => {
    try {
      const orderId = req.params.orderId as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid orderId format' });
      }
      const result = await logisticsService.recordTrackingPing(orderId, req.user!.id, req.user!.role, {
        latitude: Number(req.body?.latitude),
        longitude: Number(req.body?.longitude),
        speedKmh: req.body?.speedKmh !== undefined ? Number(req.body.speedKmh) : undefined,
        headingDeg: req.body?.headingDeg !== undefined ? Number(req.body.headingDeg) : undefined,
        etaMinutes: req.body?.etaMinutes !== undefined ? Number(req.body.etaMinutes) : undefined,
        status: req.body?.status ? (String(req.body.status).toUpperCase() as ShipmentStatus) : undefined,
      });
      return res.status(201).json({
        success: true,
        message: 'GPS tracking ping recorded',
        data: result,
      });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'ORDER_NOT_FOUND' || msg === 'SHIPMENT_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Shipment not found' });
      }
      if (msg === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (msg.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
      }
      req.log?.error({ err }, 'Record GPS ping error');
      return res.status(500).json({ success: false, message: 'Failed to record GPS tracking ping' });
    }
  }
);
