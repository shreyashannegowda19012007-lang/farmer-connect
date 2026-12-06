import { Router } from 'express';
import { prisma } from '../prismaClient';
import { authenticate, authorize } from '../middleware/auth';
import { isNonEmptyString, isPositiveFiniteNumber, isValidUUID, roundQuantity } from '../utils/validation';

const router = Router();

// GET /api/requirements
// Suppliers and Admins see all open requirements; Buyers see only their own open requirements.
router.get('/', authenticate, async (req, res) => {
  try {
    const whereClause: { status: string; buyerId?: string } = { status: 'OPEN' };
    if (req.user!.role === 'BUYER') {
      whereClause.buyerId = req.user!.id;
    }

    const requirements = await prisma.requirement.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: {
          select: { id: true, name: true, location: true },
        },
      },
    });
    res.json({ success: true, data: { requirements } });
  } catch (error) {
    console.error('Get requirements error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/requirements/mine
// Return only the authenticated buyer's requirements
router.get('/mine', authenticate, authorize(['BUYER']), async (req, res) => {
  try {
    const requirements = await prisma.requirement.findMany({
      where: { buyerId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: { requirements } });
  } catch (error) {
    console.error('Get my requirements error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/requirements/:id
// View specific requirement (Buyers can only view their own; suppliers/admins can view open or any)
router.get('/:id', authenticate, async (req, res) => {
  try {
    const reqId = req.params.id as string;
    if (!isValidUUID(reqId)) {
      return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
    }

    const requirement = await prisma.requirement.findUnique({
      where: { id: reqId },
      include: {
        buyer: {
          select: { id: true, name: true, location: true },
        },
      },
    });

    if (!requirement) {
      return res.status(404).json({ success: false, message: 'Requirement not found' });
    }

    if (req.user!.role === 'BUYER' && requirement.buyerId !== req.user!.id) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot view another buyer requirement' });
    }

    res.json({ success: true, data: { requirement } });
  } catch (error) {
    console.error('Get requirement by id error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/requirements
// Create new requirement. Permit only BUYER.
router.post('/', authenticate, authorize(['BUYER']), async (req, res) => {
  try {
    const { crop, quantity, qualityGrade, deliveryLocation } = req.body ?? {};

    if (
      !isNonEmptyString(crop) ||
      !isPositiveFiniteNumber(quantity) ||
      !isNonEmptyString(qualityGrade) ||
      !isNonEmptyString(deliveryLocation)
    ) {
      return res.status(400).json({ success: false, message: 'Valid crop, quantity, qualityGrade, and deliveryLocation are required' });
    }

    const requirement = await prisma.requirement.create({
      data: {
        buyerId: req.user!.id,
        crop: crop.trim(),
        quantity: roundQuantity(quantity),
        qualityGrade: qualityGrade.trim(),
        deliveryLocation: deliveryLocation.trim(),
        status: 'OPEN',
      },
    });

    res.status(201).json({ success: true, message: 'Requirement created successfully', data: { requirement } });
  } catch (error) {
    console.error('Create requirement error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// PATCH /api/requirements/:id
// Update requirement. Permit only owner or admin.
router.patch('/:id', authenticate, authorize(['BUYER', 'ADMIN']), async (req, res) => {
  try {
    const reqId = req.params.id as string;
    if (!isValidUUID(reqId)) {
      return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
    }
    const { crop, quantity, qualityGrade, deliveryLocation, status } = req.body ?? {};

    const existingReq = await prisma.requirement.findUnique({ where: { id: reqId } });
    if (!existingReq) {
      return res.status(404).json({ success: false, message: 'Requirement not found' });
    }

    if (existingReq.buyerId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to modify this record' });
    }

    const updateData: Record<string, unknown> = {};
    if (crop !== undefined) {
      if (!isNonEmptyString(crop)) return res.status(400).json({ success: false, message: 'Invalid crop' });
      updateData.crop = crop.trim();
    }
    if (quantity !== undefined) {
      if (!isPositiveFiniteNumber(quantity)) return res.status(400).json({ success: false, message: 'Quantity must be a positive number' });
      updateData.quantity = roundQuantity(quantity);
    }
    if (qualityGrade !== undefined) {
      if (!isNonEmptyString(qualityGrade)) return res.status(400).json({ success: false, message: 'Invalid quality grade' });
      updateData.qualityGrade = qualityGrade.trim();
    }
    if (deliveryLocation !== undefined) {
      if (!isNonEmptyString(deliveryLocation)) return res.status(400).json({ success: false, message: 'Invalid delivery location' });
      updateData.deliveryLocation = deliveryLocation.trim();
    }
    if (status !== undefined) {
      if (typeof status !== 'string' || !['OPEN', 'FULFILLED', 'CANCELLED'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      updateData.status = status;
    }

    const updatedReq = await prisma.requirement.update({
      where: { id: reqId },
      data: updateData,
    });

    res.json({ success: true, message: 'Requirement updated successfully', data: { requirement: updatedReq } });
  } catch (error) {
    console.error('Update requirement error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// DELETE /api/requirements/:id
// Delete requirement. Permit only owner or admin.
router.delete('/:id', authenticate, authorize(['BUYER', 'ADMIN']), async (req, res) => {
  try {
    const reqId = req.params.id as string;
    if (!isValidUUID(reqId)) {
      return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
    }

    const existingReq = await prisma.requirement.findUnique({ where: { id: reqId } });
    if (!existingReq) {
      return res.status(404).json({ success: false, message: 'Requirement not found' });
    }

    if (existingReq.buyerId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to delete this record' });
    }

    const orderCount = await prisma.order.count({ where: { requirementId: reqId } });
    if (orderCount > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete requirement with existing orders.'
      });
    }

    await prisma.requirement.delete({
      where: { id: reqId },
    });

    res.json({ success: true, message: 'Requirement deleted successfully' });
  } catch (error) {
    console.error('Delete requirement error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
