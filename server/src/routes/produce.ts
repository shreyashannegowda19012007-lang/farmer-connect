import { Router, Request } from 'express';
import { prisma } from '../prismaClient';
import { authenticate, authorize } from '../middleware/auth';
import {
  isNonEmptyString,
  isPositiveFiniteNumber,
  isValidUUID,
  normalizeCrop,
  normalizeGrade,
  roundQuantity,
} from '../utils/validation';

const router = Router();

interface ProduceFilters {
  crop?: string;
  location?: string;
  grade?: string;
  minQuantity?: number;
  maxPrice?: number;
  harvestDate?: string;
  harvestFrom?: Date;
  harvestTo?: Date;
  status?: string;
}

function getQueryString(val: unknown): string | undefined {
  if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  return undefined;
}

function parseNonNegativeQueryNumber(raw: unknown, fieldName: string): number | undefined {
  const str = getQueryString(raw);
  if (str === undefined) return undefined;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`INVALID_QUERY:${fieldName} must be a non-negative number`);
  }
  return num;
}

function parseQueryDate(raw: unknown, fieldName: string, endOfDay = false): Date | undefined {
  const str = getQueryString(raw);
  if (str === undefined) return undefined;
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) {
    throw new Error(`INVALID_QUERY:${fieldName} must be a valid date`);
  }
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed;
}

function parseProduceFilters(req: Request, allowStatusFilter = false): ProduceFilters {
  const q = req.query;
  const filters: ProduceFilters = {};

  const crop = getQueryString(q.crop);
  if (crop) filters.crop = normalizeCrop(crop);

  const location = getQueryString(q.location);
  if (location) filters.location = location.toLowerCase();

  const rawGrade = getQueryString(q.grade) ?? getQueryString(q.qualityGrade);
  if (rawGrade && rawGrade.toUpperCase() !== 'ALL') {
    filters.grade = normalizeGrade(rawGrade);
  }

  filters.minQuantity = parseNonNegativeQueryNumber(q.minQuantity ?? q.quantity, 'quantity');
  filters.maxPrice = parseNonNegativeQueryNumber(q.maxPrice ?? q.price, 'price');

  const exactHarvest = getQueryString(q.harvestDate);
  if (exactHarvest) {
    const parsedExact = parseQueryDate(exactHarvest, 'harvestDate');
    if (parsedExact) {
      filters.harvestDate = parsedExact.toISOString().slice(0, 10);
    }
  }
  filters.harvestFrom = parseQueryDate(q.harvestFrom, 'harvestFrom', false);
  filters.harvestTo = parseQueryDate(q.harvestTo, 'harvestTo', true);

  if (allowStatusFilter) {
    const status = getQueryString(q.status);
    if (status && status.toUpperCase() !== 'ALL') {
      if (!['AVAILABLE', 'COMMITTED', 'SOLD'].includes(status)) {
        throw new Error('INVALID_QUERY:status must be AVAILABLE, COMMITTED, or SOLD');
      }
      filters.status = status;
    }
  }

  return filters;
}

function applyProduceFilters<
  T extends {
    crop: string;
    location: string;
    qualityGrade: string;
    quantity: number;
    expectedPrice: number;
    harvestDate: Date;
    status: string;
  }
>(items: T[], filters: ProduceFilters): T[] {
  return items.filter(p => {
    if (filters.crop && !normalizeCrop(p.crop).includes(filters.crop)) return false;
    if (filters.location && !p.location.toLowerCase().includes(filters.location)) return false;
    if (filters.grade && normalizeGrade(p.qualityGrade) !== filters.grade) return false;
    if (filters.minQuantity !== undefined && p.quantity < filters.minQuantity) return false;
    if (filters.maxPrice !== undefined && p.expectedPrice > filters.maxPrice) return false;
    if (filters.harvestDate && p.harvestDate.toISOString().slice(0, 10) !== filters.harvestDate) return false;
    if (filters.harvestFrom && p.harvestDate < filters.harvestFrom) return false;
    if (filters.harvestTo && p.harvestDate > filters.harvestTo) return false;
    if (filters.status && p.status !== filters.status) return false;
    return true;
  });
}

// GET /api/produce
// Returns available produce with positive inventory, optionally filtered by crop, location, grade, quantity, price, and harvest date
router.get('/', authenticate, async (req, res) => {
  try {
    const filters = parseProduceFilters(req, false);

    const rawProduce = await prisma.produce.findMany({
      where: { status: 'AVAILABLE', quantity: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: {
          select: { id: true, name: true, location: true },
        },
      },
    });
    const produce = applyProduceFilters(rawProduce, filters);
    res.json({ success: true, data: { produce } });
  } catch (error: any) {
    if (typeof error?.message === 'string' && error.message.startsWith('INVALID_QUERY:')) {
      return res.status(400).json({ success: false, message: error.message.slice('INVALID_QUERY:'.length) });
    }
    console.error('Get produce error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/produce/mine
// Return only the authenticated user's produce (supports optional filtering)
router.get('/mine', authenticate, authorize(['FARMER', 'FPO']), async (req, res) => {
  try {
    const filters = parseProduceFilters(req, true);

    const rawProduce = await prisma.produce.findMany({
      where: { supplierId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    const produce = applyProduceFilters(rawProduce, filters);
    res.json({ success: true, data: { produce } });
  } catch (error: any) {
    if (typeof error?.message === 'string' && error.message.startsWith('INVALID_QUERY:')) {
      return res.status(400).json({ success: false, message: error.message.slice('INVALID_QUERY:'.length) });
    }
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
