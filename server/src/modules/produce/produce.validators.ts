import { Request } from 'express';
import { ProduceStatus } from '@prisma/client';
import {
  isNonEmptyString,
  isPositiveFiniteNumber,
  isValidCoordinates,
  isValidUUID,
  normalizeCrop,
  normalizeGrade,
  roundQuantity,
} from '../../utils/validation';

export interface ProduceFilters {
  crop?: string;
  location?: string;
  grade?: string;
  minQuantity?: number;
  maxPrice?: number;
  harvestDate?: string;
  harvestFrom?: Date;
  harvestTo?: Date;
  status?: ProduceStatus;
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

export function parseProduceFilters(req: Request, allowStatusFilter = false): ProduceFilters {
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
      if (!Object.values(ProduceStatus).includes(status as ProduceStatus)) {
        throw new Error('INVALID_QUERY:status must be AVAILABLE, SOLD, EXPIRED, or DRAFT');
      }
      filters.status = status as ProduceStatus;
    }
  }

  return filters;
}

export function applyProduceFilters<
  T extends {
    crop: string;
    location: string;
    qualityGrade: string;
    quantity: number;
    expectedPrice: number;
    harvestDate: Date;
    status: ProduceStatus;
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

export function validateCreateProduceBody(body: Record<string, unknown>) {
  const { crop, quantity, harvestDate, location, qualityGrade, expectedPrice, latitude, longitude, farmId } = body;

  if (
    !isNonEmptyString(crop) ||
    !isPositiveFiniteNumber(quantity) ||
    !isNonEmptyString(harvestDate) ||
    !isNonEmptyString(location) ||
    !isNonEmptyString(qualityGrade) ||
    !isPositiveFiniteNumber(expectedPrice)
  ) {
    return { error: 'Valid crop, quantity, harvestDate, location, qualityGrade, and expectedPrice are required' };
  }

  const parsedDate = new Date(harvestDate);
  if (isNaN(parsedDate.getTime())) {
    return { error: 'Invalid harvest date' };
  }

  if ((latitude !== undefined || longitude !== undefined) && !isValidCoordinates(latitude, longitude)) {
    return { error: 'Invalid latitude/longitude coordinates' };
  }

  if (farmId !== undefined && farmId !== null && !isValidUUID(farmId)) {
    return { error: 'Invalid farmId format' };
  }

  return {
    data: {
      crop: crop.trim(),
      quantity: roundQuantity(quantity),
      harvestDate: parsedDate,
      location: location.trim(),
      qualityGrade: qualityGrade.trim(),
      expectedPrice: Math.round(expectedPrice * 100) / 100,
      latitude: typeof latitude === 'number' ? latitude : undefined,
      longitude: typeof longitude === 'number' ? longitude : undefined,
      farmId: typeof farmId === 'string' ? farmId : undefined,
    },
  };
}
