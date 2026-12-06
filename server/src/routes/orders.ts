import { Router } from 'express';
import { prisma } from '../prismaClient';
import { authenticate, authorize } from '../middleware/auth';
import { EscrowService } from '../services/escrowService';
import {
  isValidUUID,
  isPositiveFiniteNumber,
  normalizeCrop,
  normalizeGrade,
  roundQuantity,
} from '../utils/validation';

const router = Router();
const escrowService = new EscrowService();

const VALID_STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'];

// State machine for allowed transitions
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'PICKUP', 'CANCELLED'],
  PROCESSING: ['PICKUP', 'CANCELLED'],
  PICKUP: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [], // Terminal state
  CANCELLED: [], // Terminal state
};

// GET /api/orders
// Admins see all. Buyers/Farmers see their own.
router.get('/', authenticate, async (req, res) => {
  try {
    let whereClause = {};
    if (req.user!.role !== 'ADMIN') {
      whereClause = {
        OR: [
          { buyerId: req.user!.id },
          { supplierId: req.user!.id }
        ]
      };
    }

    const orders = await prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { name: true, location: true } },
        supplier: { select: { name: true, location: true } },
        produce: { select: { crop: true } },
        events: { orderBy: { createdAt: 'asc' } },
      }
    });

    res.json({ success: true, data: { orders } });
  } catch (error) {
    console.error('Get orders error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/orders/mine
// Returns orders where the user is either buyer or supplier
router.get('/mine', authenticate, async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: {
        OR: [
          { buyerId: req.user!.id },
          { supplierId: req.user!.id }
        ]
      },
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { name: true, location: true } },
        supplier: { select: { name: true, location: true } },
        produce: { select: { crop: true } },
        events: { orderBy: { createdAt: 'asc' } },
      }
    });
    res.json({ success: true, data: { orders } });
  } catch (error) {
    console.error('Get my orders error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/orders/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        buyer: { select: { id: true, name: true, email: true, location: true } },
        supplier: { select: { id: true, name: true, email: true, location: true } },
        produce: true,
        events: { orderBy: { createdAt: 'asc' } }
      }
    });

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    // Access control
    if (order.buyerId !== req.user!.id && order.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot view this order' });
    }

    res.json({ success: true, data: { order } });
  } catch (error) {
    console.error('Get order by id error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/orders
// Create an order and deduct inventory atomically
router.post('/', authenticate, authorize(['BUYER']), async (req, res) => {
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

    // Transaction to prevent overselling
    const result = await prisma.$transaction(async (tx) => {
      const produce = await tx.produce.findUnique({ where: { id: produceId } });

      if (!produce) {
        throw new Error('PRODUCE_NOT_FOUND');
      }

      if (produce.status !== 'AVAILABLE') {
        throw new Error('PRODUCE_UNAVAILABLE');
      }

      if (produce.quantity < orderQty) {
        throw new Error('INSUFFICIENT_INVENTORY');
      }

      // If a requirementId is provided, verify ownership, alignment, and deduct/fulfill requirement
      if (requirementId) {
        const reqCheck = await tx.requirement.findUnique({ where: { id: requirementId } });
        if (!reqCheck || reqCheck.buyerId !== req.user!.id || reqCheck.status !== 'OPEN') {
          throw new Error('INVALID_REQUIREMENT');
        }

        if (
          normalizeCrop(reqCheck.crop) !== normalizeCrop(produce.crop) ||
          normalizeGrade(reqCheck.qualityGrade) !== normalizeGrade(produce.qualityGrade)
        ) {
          throw new Error('REQUIREMENT_MISMATCH');
        }

        if (orderQty > reqCheck.quantity) {
          throw new Error('REQUIREMENT_QUANTITY_EXCEEDED');
        }

        const remainingReqQty = roundQuantity(reqCheck.quantity - orderQty);
        await tx.requirement.update({
          where: { id: requirementId },
          data: {
            quantity: remainingReqQty,
            status: remainingReqQty === 0 ? 'FULFILLED' : 'OPEN',
          }
        });
      }

      // 2. Deduct produce inventory with floating-point tolerance
      const newQuantity = roundQuantity(produce.quantity - orderQty);
      const newProduceStatus = newQuantity === 0 ? 'SOLD' : 'AVAILABLE';

      await tx.produce.update({
        where: { id: produceId },
        data: {
          quantity: newQuantity,
          status: newProduceStatus
        }
      });

      // 3. Create the order
      const order = await tx.order.create({
        data: {
          produceId,
          requirementId: requirementId || null,
          buyerId: req.user!.id,
          supplierId: produce.supplierId,
          agreedQuantity: orderQty,
          agreedPrice: produce.expectedPrice, // Deriving price from the produce listing
          status: 'PENDING',
          events: {
            create: [
              {
                status: 'PENDING',
                description: 'Order placed by buyer',
                location: 'System'
              }
            ]
          }
        },
        include: {
          produce: true,
          events: true
        }
      });

      return order;
    });

    res.status(201).json({ success: true, message: 'Order created successfully', data: { order: result } });
  } catch (error: any) {
    if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
    if (error.message === 'PRODUCE_UNAVAILABLE') return res.status(409).json({ success: false, message: 'Produce is no longer available' });
    if (error.message === 'INSUFFICIENT_INVENTORY') return res.status(409).json({ success: false, message: 'Insufficient inventory available' });
    if (error.message === 'INVALID_REQUIREMENT') return res.status(400).json({ success: false, message: 'Invalid or unauthorized requirement' });
    if (error.message === 'REQUIREMENT_MISMATCH') return res.status(400).json({ success: false, message: 'Produce crop or grade does not match requirement' });
    if (error.message === 'REQUIREMENT_QUANTITY_EXCEEDED') return res.status(400).json({ success: false, message: 'Order quantity exceeds open requirement quantity' });

    console.error('Order creation error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// PATCH /api/orders/:id/status
// Update order status based on strict state machine and role permissions
router.patch('/:id/status', authenticate, async (req, res) => {
  try {
    const { status, description, location } = req.body ?? {};
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }

    if (typeof status !== 'string' || !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    if (description !== undefined && description !== null && typeof description !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid description format' });
    }

    if (location !== undefined && location !== null && typeof location !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid location format' });
    }

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const currentOrder = await tx.order.findUnique({ where: { id: orderId } });
      if (!currentOrder) throw new Error('ORDER_NOT_FOUND');

      // Access control
      if (currentOrder.buyerId !== req.user!.id && currentOrder.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
        throw new Error('FORBIDDEN');
      }

      if (currentOrder.status === status) {
        throw new Error('NO_CHANGE');
      }

      // Enforce state machine transitions for ALL roles (including ADMIN) so terminal states cannot be reopened
      const allowedNextStatuses = ALLOWED_TRANSITIONS[currentOrder.status] || [];
      if (!allowedNextStatuses.includes(status)) {
        throw new Error('INVALID_TRANSITION');
      }

      // Role-specific transition restrictions
      if (req.user!.role !== 'ADMIN') {
        if (req.user!.id === currentOrder.buyerId) {
          // Buyer cannot confirm or advance fulfillment steps
          if (['CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT'].includes(status)) {
            throw new Error('FORBIDDEN');
          }
          // Buyer can only cancel while PENDING or CONFIRMED (not once PROCESSING/PICKUP/IN_TRANSIT)
          if (status === 'CANCELLED' && !['PENDING', 'CONFIRMED'].includes(currentOrder.status)) {
            throw new Error('FORBIDDEN');
          }
        } else if (req.user!.id === currentOrder.supplierId) {
          // Suppliers cannot self-mark orders as DELIVERED without buyer confirmation
          if (status === 'DELIVERED') {
            throw new Error('FORBIDDEN');
          }
          // Suppliers cannot cancel once goods are IN_TRANSIT
          if (status === 'CANCELLED' && currentOrder.status === 'IN_TRANSIT') {
            throw new Error('FORBIDDEN');
          }
        }
      }

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status }
      });

      await tx.orderEvent.create({
        data: {
          orderId,
          status,
          description: (description && description.trim()) || `Status updated to ${status}`,
          location: location && location.trim() ? location.trim() : null
        }
      });

      // If cancelled, restock inventory, restore linked requirement, and cancel/refund payments & escrow
      if (status === 'CANCELLED') {
        const produce = await tx.produce.findUnique({ where: { id: currentOrder.produceId } });
        if (produce) {
          await tx.produce.update({
            where: { id: produce.id },
            data: {
              quantity: roundQuantity(produce.quantity + currentOrder.agreedQuantity),
              status: 'AVAILABLE'
            }
          });
        }

        if (currentOrder.requirementId) {
          const linkedReq = await tx.requirement.findUnique({ where: { id: currentOrder.requirementId } });
          if (linkedReq && linkedReq.status !== 'CANCELLED') {
            await tx.requirement.update({
              where: { id: linkedReq.id },
              data: {
                quantity: roundQuantity(linkedReq.quantity + currentOrder.agreedQuantity),
                status: 'OPEN',
              }
            });
          }
        }

        await escrowService.cancelOrderEscrowInTx(tx, orderId);
      }

      return updated;
    });

    res.json({ success: true, message: 'Order status updated', data: { order: updatedOrder } });
  } catch (error: any) {
    if (error.message === 'ORDER_NOT_FOUND') return res.status(404).json({ success: false, message: 'Order not found' });
    if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
    if (error.message === 'INVALID_TRANSITION') return res.status(400).json({ success: false, message: 'Invalid status transition' });
    if (error.message === 'NO_CHANGE') return res.status(400).json({ success: false, message: 'Status is already set to requested value' });

    console.error('Update order status error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/orders/:id/events
// Fetch traceability timeline
router.get('/:id/events', authenticate, async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.buyerId !== req.user!.id && order.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const events = await prisma.orderEvent.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' }
    });

    res.json({ success: true, data: { events } });
  } catch (error) {
    console.error('Get order events error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/orders/:id/payment
// Fetch payment details for an order (returns null when no payment exists yet)
router.get('/:id/payment', authenticate, async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: { orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }] } }
    });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.buyerId !== req.user!.id && order.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: { payment: order.payments[0] || null } });
  } catch (error) {
    console.error('Get order payment error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/orders/:id/escrow
// Fetch escrow ledger entries for an order
router.get('/:id/escrow', authenticate, async (req, res) => {
  try {
    const orderId = req.params.id as string;
    if (!isValidUUID(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { escrowEntries: { orderBy: { createdAt: 'desc' } } }
    });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (order.buyerId !== req.user!.id && order.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    res.json({ success: true, data: { escrowEntries: order.escrowEntries } });
  } catch (error) {
    console.error('Get order escrow error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
