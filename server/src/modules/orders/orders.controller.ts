import { Request, Response } from 'express';
import { OrderStatus } from '@prisma/client';
import { ordersService } from './orders.service';
import { isPositiveFiniteNumber, isValidUUID, roundQuantity } from '../../utils/validation';

const VALID_STATUSES = Object.values(OrderStatus);

export class OrdersController {
  async listOrders(req: Request, res: Response) {
    try {
      const orders = await ordersService.listOrders(req.user!.id, req.user!.role);
      res.json({ success: true, data: { orders } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get orders error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async listMine(req: Request, res: Response) {
    try {
      const orders = await ordersService.listMine(req.user!.id);
      res.json({ success: true, data: { orders } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get my orders error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const orderId = req.params.id as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      const order = await ordersService.getById(orderId, req.user!.id, req.user!.role);
      res.json({ success: true, data: { order } });
    } catch (error: any) {
      if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden: Cannot view this order' });
      req.log?.error({ err: error }, 'Get order by id error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async create(req: Request, res: Response) {
    try {
      const { produceId, requirementId, quantity } = req.body ?? {};
      if (!isValidUUID(produceId) || !isPositiveFiniteNumber(quantity)) {
        return res.status(400).json({ success: false, message: 'Invalid input. Valid produceId and positive quantity required.' });
      }
      if (requirementId !== undefined && requirementId !== null && !isValidUUID(requirementId)) {
        return res.status(400).json({ success: false, message: 'Invalid requirementId format' });
      }

      const orderQty = roundQuantity(quantity);
      if (orderQty <= 0) {
        return res.status(400).json({ success: false, message: 'Quantity must be positive' });
      }

      const order = await ordersService.createOrder(
        req.user!.id,
        produceId,
        typeof requirementId === 'string' ? requirementId : undefined,
        orderQty,
        req
      );
      res.status(201).json({ success: true, message: 'Order created successfully', data: { order } });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'PRODUCE_UNAVAILABLE') return res.status(409).json({ success: false, message: 'Produce is no longer available' });
      if (error.message === 'INSUFFICIENT_INVENTORY') return res.status(409).json({ success: false, message: 'Insufficient inventory available' });
      if (error.message === 'ORDER_BELOW_MIN_QTY') return res.status(400).json({ success: false, message: 'Order quantity is below the minimum order quantity for this listing' });
      if (error.message === 'ORDER_ABOVE_MAX_QTY') return res.status(400).json({ success: false, message: 'Order quantity exceeds the maximum order quantity per order' });
      if (error.message === 'INVALID_REQUIREMENT') return res.status(400).json({ success: false, message: 'Invalid or unauthorized requirement' });
      if (error.message === 'REQUIREMENT_MISMATCH') return res.status(400).json({ success: false, message: 'Produce crop or grade does not match requirement' });
      if (error.message === 'REQUIREMENT_QUANTITY_EXCEEDED') return res.status(400).json({ success: false, message: 'Order quantity exceeds open requirement quantity' });

      req.log?.error({ err: error }, 'Order creation error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async updateStatus(req: Request, res: Response) {
    try {
      const { status, description, location } = req.body ?? {};
      const orderId = req.params.id as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      if (typeof status !== 'string' || !VALID_STATUSES.includes(status as OrderStatus)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      if (description !== undefined && description !== null && typeof description !== 'string') {
        return res.status(400).json({ success: false, message: 'Invalid description format' });
      }
      if (location !== undefined && location !== null && typeof location !== 'string') {
        return res.status(400).json({ success: false, message: 'Invalid location format' });
      }

      const order = await ordersService.updateStatus(
        orderId,
        req.user!.id,
        req.user!.role,
        status as OrderStatus,
        description,
        location,
        req
      );
      res.json({ success: true, message: 'Order status updated', data: { order } });
    } catch (error: any) {
      if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (error.message === 'HANDOVER_VERIFICATION_REQUIRED') {
        return res.status(400).json({ success: false, message: 'Use OTP/QR handover confirmation endpoint to mark PICKED_UP' });
      }
      if (error.message === 'USE_NO_SHOW_ENDPOINT') {
        return res.status(400).json({ success: false, message: 'Use the no-show endpoint to mark NO_SHOW' });
      }
      if (error.message === 'INVALID_TRANSITION') return res.status(400).json({ success: false, message: 'Invalid status transition' });
      if (error.message === 'NO_CHANGE') return res.status(400).json({ success: false, message: 'Status is already set to requested value' });

      req.log?.error({ err: error }, 'Update order status error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getEvents(req: Request, res: Response) {
    try {
      const orderId = req.params.id as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      const events = await ordersService.getEvents(orderId, req.user!.id, req.user!.role);
      res.json({ success: true, data: { events } });
    } catch (error: any) {
      if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Get order events error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getPayment(req: Request, res: Response) {
    try {
      const orderId = req.params.id as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      const payment = await ordersService.getLatestPayment(orderId, req.user!.id, req.user!.role);
      res.json({ success: true, data: { payment } });
    } catch (error: any) {
      if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Get order payment error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getEscrow(req: Request, res: Response) {
    try {
      const orderId = req.params.id as string;
      if (!isValidUUID(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      const escrowEntries = await ordersService.getEscrowEntries(orderId, req.user!.id, req.user!.role);
      res.json({ success: true, data: { escrowEntries } });
    } catch (error: any) {
      if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Get order escrow error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const ordersController = new OrdersController();
