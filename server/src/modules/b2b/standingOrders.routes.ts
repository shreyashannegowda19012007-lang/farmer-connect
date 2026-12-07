import { Router } from 'express';
import { StandingOrderCadence, StandingOrderStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { isValidUUID } from '../../utils/validation';
import { standingOrdersService } from './standingOrders.service';

export const b2bRouter = Router();
export const adminB2bRouter = Router();

b2bRouter.post('/standing-orders', authenticate, authorize(['BUYER']), async (req, res) => {
  try {
    const {
      supplierId,
      produceId,
      crop,
      qualityGrade,
      quantityPerCycle,
      maxPricePaisePerKg,
      cadence,
      deliveryLocation,
      corridorCode,
    } = req.body ?? {};

    const created = await standingOrdersService.createStandingOrder(
      req.user!.id,
      {
        supplierId: typeof supplierId === 'string' ? supplierId : undefined,
        produceId: typeof produceId === 'string' ? produceId : undefined,
        crop: String(crop || ''),
        qualityGrade: String(qualityGrade || ''),
        quantityPerCycle: Number(quantityPerCycle),
        maxPricePaisePerKg: Number(maxPricePaisePerKg),
        cadence: String(cadence || 'WEEKLY').toUpperCase() as StandingOrderCadence,
        deliveryLocation: String(deliveryLocation || ''),
        corridorCode: typeof corridorCode === 'string' ? corridorCode : undefined,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: 'B2B standing order created',
      data: { standingOrder: created },
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    }
    if (msg === 'PRODUCE_NOT_FOUND' || msg === 'SUPPLIER_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Supplier or produce not found' });
    }
    req.log?.error({ err }, 'Create standing order error');
    return res.status(500).json({ success: false, message: 'Failed to create standing order' });
  }
});

b2bRouter.get('/standing-orders/mine', authenticate, async (req, res) => {
  try {
    const standingOrders = await standingOrdersService.listMine(req.user!.id, req.user!.role);
    return res.json({ success: true, data: { standingOrders } });
  } catch (err) {
    req.log?.error({ err }, 'List standing orders error');
    return res.status(500).json({ success: false, message: 'Failed to load standing orders' });
  }
});

b2bRouter.patch('/standing-orders/:id', authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    if (!isValidUUID(id)) {
      return res.status(400).json({ success: false, message: 'Invalid standing order ID' });
    }
    const status = String(req.body?.status || '').toUpperCase() as StandingOrderStatus;
    const updated = await standingOrdersService.updateStandingOrderStatus(
      id,
      req.user!.id,
      req.user!.role,
      status,
      req
    );
    return res.json({
      success: true,
      message: `Standing order marked ${updated.status}`,
      data: { standingOrder: updated },
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'STANDING_ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Standing order not found' });
    if (msg === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (msg.startsWith('VALIDATION:')) return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    req.log?.error({ err }, 'Update standing order error');
    return res.status(500).json({ success: false, message: 'Failed to update standing order' });
  }
});

b2bRouter.post('/standing-orders/:id/execute', authenticate, authorize(['BUYER', 'ADMIN']), async (req, res) => {
  try {
    const id = req.params.id as string;
    if (!isValidUUID(id)) {
      return res.status(400).json({ success: false, message: 'Invalid standing order ID' });
    }
    const result = await standingOrdersService.executeCycle(id, req.user!.id, req.user!.role, req);
    return res.status(201).json({
      success: true,
      message: `Executed standing order cycle #${result.standingOrder.totalCyclesExecuted}`,
      data: result,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'STANDING_ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Standing order not found' });
    if (msg === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (msg === 'INSUFFICIENT_INVENTORY') {
      return res.status(409).json({ success: false, message: 'Insufficient shared produce inventory for this cycle' });
    }
    if (msg === 'PRICE_ABOVE_CAP') {
      return res.status(409).json({ success: false, message: 'Produce price exceeds standing order cap' });
    }
    if (msg.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    }
    req.log?.error({ err }, 'Execute standing order cycle error');
    return res.status(500).json({ success: false, message: 'Failed to execute standing order cycle' });
  }
});

adminB2bRouter.post('/standing-orders/run-due', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const data = await standingOrdersService.runDueStandingOrders();
    return res.json({ success: true, message: 'Due standing orders sweep completed', data });
  } catch (err) {
    req.log?.error({ err }, 'Run due standing orders error');
    return res.status(500).json({ success: false, message: 'Failed to run due standing orders' });
  }
});
