import { Router } from 'express';
import { prisma } from '../prismaClient';
import { authenticate, authorize } from '../middleware/auth';
import { isNonEmptyString, isPositiveFiniteNumber, isValidUUID, roundQuantity } from '../utils/validation';

const router = Router();

// GET /api/produce
// Returns all available produce with positive inventory
router.get('/', authenticate, async (_req, res) => {
  try {
    const produce = await prisma.produce.findMany({
      where: { status: 'AVAILABLE', quantity: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: {
          select: { id: true, name: true, location: true },
        },
      },
    });
    res.json({ success: true, data: { produce } });
  } catch (error) {
    console.error('Get produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/produce/mine
// Return only the authenticated user's produce
router.get('/mine', authenticate, authorize(['FARMER', 'FPO']), async (req, res) => {
  try {
    const produce = await prisma.produce.findMany({
      where: { supplierId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: { produce } });
  } catch (error) {
    console.error('Get my produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/produce/:id
// View specific produce
router.get('/:id', authenticate, async (req, res) => {
  try {
    const produceId = req.params.id as string;
    if (!isValidUUID(produceId)) {
      return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
    }

    const produce = await prisma.produce.findUnique({
      where: { id: produceId },
      include: {
        supplier: {
          select: { id: true, name: true, location: true },
        },
      },
    });

    if (!produce) {
      return res.status(404).json({ success: false, message: 'Produce not found' });
    }

    res.json({ success: true, data: { produce } });
  } catch (error) {
    console.error('Get produce by id error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/produce
// Create new produce. Permit only FARMER and FPO.
router.post('/', authenticate, authorize(['FARMER', 'FPO']), async (req, res) => {
  try {
    const { crop, quantity, harvestDate, location, qualityGrade, expectedPrice } = req.body ?? {};

    if (
      !isNonEmptyString(crop) ||
      !isPositiveFiniteNumber(quantity) ||
      !isNonEmptyString(harvestDate) ||
      !isNonEmptyString(location) ||
      !isNonEmptyString(qualityGrade) ||
      !isPositiveFiniteNumber(expectedPrice)
    ) {
      return res.status(400).json({ success: false, message: 'Valid crop, quantity, harvestDate, location, qualityGrade, and expectedPrice are required' });
    }

    const parsedDate = new Date(harvestDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid harvest date' });
    }

    const produce = await prisma.produce.create({
      data: {
        supplierId: req.user!.id,
        crop: crop.trim(),
        quantity: roundQuantity(quantity),
        harvestDate: parsedDate,
        location: location.trim(),
        qualityGrade: qualityGrade.trim(),
        expectedPrice: Math.round(expectedPrice * 100) / 100,
        status: 'AVAILABLE',
      },
    });

    res.status(201).json({ success: true, message: 'Produce created successfully', data: { produce } });
  } catch (error) {
    console.error('Create produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// PATCH /api/produce/:id
// Update produce. Permit only owner or admin.
router.patch('/:id', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const produceId = req.params.id as string;
    if (!isValidUUID(produceId)) {
      return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
    }
    const { crop, quantity, harvestDate, location, qualityGrade, expectedPrice, status } = req.body ?? {};

    const existingProduce = await prisma.produce.findUnique({ where: { id: produceId } });
    if (!existingProduce) {
      return res.status(404).json({ success: false, message: 'Produce not found' });
    }

    if (existingProduce.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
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
    if (harvestDate !== undefined) {
      if (!isNonEmptyString(harvestDate)) return res.status(400).json({ success: false, message: 'Invalid harvest date' });
      const parsedDate = new Date(harvestDate);
      if (isNaN(parsedDate.getTime())) return res.status(400).json({ success: false, message: 'Invalid harvest date' });
      updateData.harvestDate = parsedDate;
    }
    if (location !== undefined) {
      if (!isNonEmptyString(location)) return res.status(400).json({ success: false, message: 'Invalid location' });
      updateData.location = location.trim();
    }
    if (qualityGrade !== undefined) {
      if (!isNonEmptyString(qualityGrade)) return res.status(400).json({ success: false, message: 'Invalid quality grade' });
      updateData.qualityGrade = qualityGrade.trim();
    }
    if (expectedPrice !== undefined) {
      if (!isPositiveFiniteNumber(expectedPrice)) return res.status(400).json({ success: false, message: 'Expected price must be a positive number' });
      updateData.expectedPrice = Math.round(expectedPrice * 100) / 100;
    }
    if (status !== undefined) {
      if (typeof status !== 'string' || !['AVAILABLE', 'COMMITTED', 'SOLD'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      const resultingQuantity = updateData.quantity !== undefined ? (updateData.quantity as number) : existingProduce.quantity;
      if (status === 'AVAILABLE' && resultingQuantity <= 0) {
        return res.status(400).json({ success: false, message: 'Cannot set status to AVAILABLE when quantity is zero' });
      }
      if (status === 'SOLD') {
        const activeOrderCount = await prisma.order.count({
          where: { produceId, status: { notIn: ['DELIVERED', 'CANCELLED'] } }
        });
        if (activeOrderCount > 0) {
          return res.status(400).json({ success: false, message: 'Cannot mark produce as SOLD while active orders are pending' });
        }
      }
      updateData.status = status;
    }

    const updatedProduce = await prisma.produce.update({
      where: { id: produceId },
      data: updateData,
    });

    res.json({ success: true, message: 'Produce updated successfully', data: { produce: updatedProduce } });
  } catch (error) {
    console.error('Update produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// DELETE /api/produce/:id
// Delete produce. Permit only owner or admin.
router.delete('/:id', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const produceId = req.params.id as string;
    if (!isValidUUID(produceId)) {
      return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
    }

    const existingProduce = await prisma.produce.findUnique({ where: { id: produceId } });
    if (!existingProduce) {
      return res.status(404).json({ success: false, message: 'Produce not found' });
    }

    if (existingProduce.supplierId !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to delete this record' });
    }

    const orderCount = await prisma.order.count({ where: { produceId } });
    if (orderCount > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete produce with existing orders. You may update its status to SOLD or adjust quantity instead.'
      });
    }

    await prisma.produce.delete({
      where: { id: produceId },
    });

    res.json({ success: true, message: 'Produce deleted successfully' });
  } catch (error) {
    console.error('Delete produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
