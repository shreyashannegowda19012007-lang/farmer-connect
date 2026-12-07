import { Request } from 'express';
import { ListingTier, ProduceStatus, ProduceUnit } from '@prisma/client';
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
  listingTier?: ListingTier;
  unit?: ProduceUnit;
  verifiedOnly?: boolean;
  availableNow?: boolean;
  corridorCode?: string;
}

export interface BulkDiscountTier {
  minQty: number;
  discountBps: number;
}

export function validateBulkDiscountTiers(raw: unknown): { tiers?: BulkDiscountTier[] | null; error?: string } {
  if (raw === undefined) return {};
  if (raw === null) return { tiers: null };
  if (!Array.isArray(raw)) {
    return { error: 'bulkDiscountTiers must be an array of { minQty, discountBps }' };
  }
  const normalized: BulkDiscountTier[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { error: 'Invalid bulkDiscountTiers entry' };
    }
    const minQty = Number((item as any).minQty);
    const discountBps = Number((item as any).discountBps);
    if (!Number.isFinite(minQty) || minQty <= 0) {
      return { error: 'Each bulkDiscountTier minQty must be positive' };
    }
    if (!Number.isInteger(discountBps) || discountBps < 1 || discountBps > 5000) {
      return { error: 'Each bulkDiscountTier discountBps must be an integer between 1 and 5000' };
    }
    normalized.push({ minQty: roundQuantity(minQty), discountBps });
  }
  normalized.sort((a, b) => a.minQty - b.minQty);
  return { tiers: normalized };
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

  const tier = getQueryString(q.listingTier);
  if (tier && tier.toUpperCase() !== 'ALL') {
    if (!Object.values(ListingTier).includes(tier as ListingTier)) {
      throw new Error('INVALID_QUERY:listingTier must be RETAIL_SMALL, BULK_WHOLESALE, or BOTH');
    }
    filters.listingTier = tier as ListingTier;
  }

  const unit = getQueryString(q.unit);
  if (unit && unit.toUpperCase() !== 'ALL') {
    if (!Object.values(ProduceUnit).includes(unit as ProduceUnit)) {
      throw new Error('INVALID_QUERY:Invalid produce unit');
    }
    filters.unit = unit as ProduceUnit;
  }

  if (q.verifiedOnly === 'true') filters.verifiedOnly = true;
  if (q.availableNow === 'true') filters.availableNow = true;

  const corridorCode = getQueryString(q.corridorCode);
  if (corridorCode && corridorCode.toUpperCase() !== 'ALL') {
    filters.corridorCode = corridorCode.toUpperCase();
  }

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
    unit: ProduceUnit;
    listingTier: ListingTier;
    availableFrom: Date | null;
    availableUntil: Date | null;
    supplier?: { verificationStatus?: string } | null;
  }
>(items: T[], filters: ProduceFilters): T[] {
  const now = new Date();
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
    if (filters.unit && p.unit !== filters.unit) return false;
    if (filters.listingTier && filters.listingTier !== ListingTier.BOTH) {
      if (p.listingTier !== filters.listingTier && p.listingTier !== ListingTier.BOTH) return false;
    }
    if (filters.verifiedOnly && p.supplier?.verificationStatus !== 'VERIFIED') return false;
    if (filters.availableNow) {
      if (p.availableFrom && p.availableFrom > now) return false;
      if (p.availableUntil && p.availableUntil < now) return false;
    }
    return true;
  });
}

export function validateCreateProduceBody(body: Record<string, unknown>) {
  const {
    crop,
    quantity,
    harvestDate,
    location,
    qualityGrade,
    expectedPrice,
    latitude,
    longitude,
    farmId,
    unit,
    listingTier,
    minOrderQty,
    maxOrderQty,
    availableFrom,
    availableUntil,
    pickupPointName,
    pickupInstructions,
    pickupLat,
    pickupLng,
    status,
    forFarmerUserId,
  } = body;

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

  if ((pickupLat !== undefined || pickupLng !== undefined) && !isValidCoordinates(pickupLat, pickupLng)) {
    return { error: 'Invalid pickupLat/pickupLng coordinates' };
  }

  if (farmId !== undefined && farmId !== null && !isValidUUID(farmId)) {
    return { error: 'Invalid farmId format' };
  }

  if (forFarmerUserId !== undefined && forFarmerUserId !== null && !isValidUUID(forFarmerUserId)) {
    return { error: 'Invalid forFarmerUserId format' };
  }

  let resolvedUnit: ProduceUnit = ProduceUnit.KG;
  if (unit !== undefined) {
    if (typeof unit !== 'string' || !Object.values(ProduceUnit).includes(unit as ProduceUnit)) {
      return { error: 'Invalid produce unit' };
    }
    resolvedUnit = unit as ProduceUnit;
  }

  let resolvedTier: ListingTier = ListingTier.BOTH;
  if (listingTier !== undefined) {
    if (typeof listingTier !== 'string' || !Object.values(ListingTier).includes(listingTier as ListingTier)) {
      return { error: 'Invalid listingTier' };
    }
    resolvedTier = listingTier as ListingTier;
  }

  let resolvedMinOrderQty = 1;
  if (minOrderQty !== undefined && minOrderQty !== null) {
    if (!isPositiveFiniteNumber(minOrderQty)) {
      return { error: 'minOrderQty must be a positive number' };
    }
    resolvedMinOrderQty = roundQuantity(minOrderQty);
  }

  let resolvedMaxOrderQty: number | null = null;
  if (maxOrderQty !== undefined && maxOrderQty !== null) {
    if (!isPositiveFiniteNumber(maxOrderQty) || roundQuantity(maxOrderQty) < resolvedMinOrderQty) {
      return { error: 'maxOrderQty must be a positive number >= minOrderQty' };
    }
    resolvedMaxOrderQty = roundQuantity(maxOrderQty);
  }

  let parsedAvailFrom: Date | null = null;
  if (availableFrom !== undefined && availableFrom !== null && availableFrom !== '') {
    if (typeof availableFrom !== 'string') return { error: 'Invalid availableFrom date' };
    parsedAvailFrom = new Date(availableFrom);
    if (isNaN(parsedAvailFrom.getTime())) return { error: 'Invalid availableFrom date' };
  }

  let parsedAvailUntil: Date | null = null;
  if (availableUntil !== undefined && availableUntil !== null && availableUntil !== '') {
    if (typeof availableUntil !== 'string') return { error: 'Invalid availableUntil date' };
    parsedAvailUntil = new Date(availableUntil);
    if (isNaN(parsedAvailUntil.getTime())) return { error: 'Invalid availableUntil date' };
  }

  if (parsedAvailFrom && parsedAvailUntil && parsedAvailUntil < parsedAvailFrom) {
    return { error: 'availableUntil must be on or after availableFrom' };
  }

  let requestedStatus: ProduceStatus | undefined;
  if (status !== undefined) {
    if (status !== ProduceStatus.AVAILABLE && status !== ProduceStatus.DRAFT) {
      return { error: 'Initial status must be AVAILABLE or DRAFT' };
    }
    requestedStatus = status;
  }

  const parsedTiers = validateBulkDiscountTiers(body.bulkDiscountTiers);
  if (parsedTiers.error) {
    return { error: parsedTiers.error };
  }

  return {
    data: {
      crop: crop.trim(),
      quantity: roundQuantity(quantity),
      harvestDate: parsedDate,
      location: location.trim(),
      qualityGrade: qualityGrade.trim(),
      expectedPrice: Math.round(expectedPrice * 100) / 100,
      bulkDiscountTiers: parsedTiers.tiers ?? undefined,
      latitude: typeof latitude === 'number' ? latitude : undefined,
      longitude: typeof longitude === 'number' ? longitude : undefined,
      farmId: typeof farmId === 'string' ? farmId : undefined,
      forFarmerUserId: typeof forFarmerUserId === 'string' ? forFarmerUserId : undefined,
      unit: resolvedUnit,
      listingTier: resolvedTier,
      minOrderQty: resolvedMinOrderQty,
      maxOrderQty: resolvedMaxOrderQty,
      availableFrom: parsedAvailFrom,
      availableUntil: parsedAvailUntil,
      pickupPointName: isNonEmptyString(pickupPointName) ? pickupPointName.trim() : null,
      pickupInstructions: isNonEmptyString(pickupInstructions) ? pickupInstructions.trim() : null,
      pickupLat: typeof pickupLat === 'number' ? pickupLat : undefined,
      pickupLng: typeof pickupLng === 'number' ? pickupLng : undefined,
      status: requestedStatus,
      autoCreateSlots: body.autoCreateSlots === true,
    },
  };
}
