import { Request } from 'express';
import {
  AuditAction,
  ListingTier,
  Prisma,
  ProduceStatus,
  ProduceUnit,
  Role,
  VerificationStatus,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma, prismaRead } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { pilotConfigService } from '../pilot/pilotConfig.service';
import { slotsService } from '../bookings/slots.service';
import { geoService } from '../geo/geo.service';
import { applyProduceFilters, BulkDiscountTier, ProduceFilters, validateBulkDiscountTiers } from './produce.validators';
import {
  isNonEmptyString,
  isPositiveFiniteNumber,
  isValidCoordinates,
  roundQuantity,
} from '../../utils/validation';

export class ProduceService {
  async listAvailable(filters: ProduceFilters) {
    const rawProduce = await prismaRead.produce.findMany({
      where: { status: ProduceStatus.AVAILABLE, quantity: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: {
          select: { id: true, name: true, location: true, verificationStatus: true },
        },
        photos: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    let filtered = applyProduceFilters(rawProduce, filters);
    if (filters.corridorCode) {
      const corridor = await pilotConfigService.getCorridorByCode(filters.corridorCode);
      if (corridor) {
        const originNeedle = String(corridor.cityOrigin || '').toLowerCase();
        const destNeedle = String(corridor.cityDestination || '').toLowerCase();
        const toRad = (d: number) => (d * Math.PI) / 180;
        const maxDist = Math.max(Number(corridor.corridorRadiusKm || 25), 35);
        filtered = filtered.filter(p => {
          const lat = p.pickupLat ?? p.latitude;
          const lng = p.pickupLng ?? p.longitude;
          if (lat !== null && lng !== null) {
            const dLat = toRad(lat - corridor.centerLat);
            const dLng = toRad(lng - corridor.centerLng);
            const a =
              Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(corridor.centerLat)) * Math.cos(toRad(lat)) * Math.sin(dLng / 2) ** 2;
            const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            if (km <= maxDist) return true;
          }
          const loc = p.location.toLowerCase();
          return (originNeedle && loc.includes(originNeedle)) || (destNeedle && loc.includes(destNeedle));
        });
      }
    }
    return filtered;
  }

  async listMine(userId: string, filters: ProduceFilters) {
    const rawProduce = await prisma.produce.findMany({
      where: {
        OR: [{ supplierId: userId }, { managedByFpoId: userId }],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: {
          select: { id: true, name: true, location: true, verificationStatus: true },
        },
        photos: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    return applyProduceFilters(rawProduce, filters);
  }

  async getById(produceId: string) {
    return await prisma.produce.findUnique({
      where: { id: produceId },
      include: {
        supplier: {
          select: { id: true, name: true, location: true, verificationStatus: true },
        },
        photos: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
  }

  async create(
    actorId: string,
    actorRole: Role,
    input: {
      crop: string;
      quantity: number;
      harvestDate: Date;
      location: string;
      qualityGrade: string;
      expectedPrice: number;
      bulkDiscountTiers?: BulkDiscountTier[];
      latitude?: number;
      longitude?: number;
      farmId?: string;
      forFarmerUserId?: string;
      unit: ProduceUnit;
      listingTier: ListingTier;
      minOrderQty: number;
      maxOrderQty: number | null;
      availableFrom: Date | null;
      availableUntil: Date | null;
      pickupPointName: string | null;
      pickupInstructions: string | null;
      pickupLat?: number;
      pickupLng?: number;
      status?: ProduceStatus;
      autoCreateSlots?: boolean;
    },
    req?: Request
  ) {
    let targetSupplierId = actorId;
    let managedByFpoId: string | null = null;

    if (input.forFarmerUserId && input.forFarmerUserId !== actorId) {
      if (actorRole !== Role.FPO) {
        throw new Error('FORBIDDEN_DELEGATION');
      }
      const membership = await prisma.fpoMembership.findUnique({
        where: {
          fpoUserId_farmerUserId: { fpoUserId: actorId, farmerUserId: input.forFarmerUserId },
        },
      });
      if (!membership || membership.status !== 'ACTIVE' || !membership.canManageListings) {
        throw new Error('FORBIDDEN_DELEGATION');
      }
      targetSupplierId = input.forFarmerUserId;
      managedByFpoId = actorId;
    }

    if (input.farmId) {
      const farm = await prisma.farm.findUnique({ where: { id: input.farmId } });
      if (!farm || (farm.ownerId !== targetSupplierId && actorRole !== Role.ADMIN)) {
        throw new Error('INVALID_FARM');
      }
    }

    let finalStatus: ProduceStatus = input.status ?? ProduceStatus.AVAILABLE;
    if (ENV.REQUIRE_VERIFIED_FARMER_TO_PUBLISH || process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH === 'true') {
      const targetUser = await prisma.user.findUnique({ where: { id: targetSupplierId } });
      if (targetUser && targetUser.verificationStatus !== VerificationStatus.VERIFIED) {
        if (input.status === ProduceStatus.AVAILABLE) {
          throw new Error('VERIFICATION_REQUIRED_TO_PUBLISH');
        }
        finalStatus = ProduceStatus.DRAFT;
      }
    }

    const produce = await prisma.produce.create({
      data: {
        supplierId: targetSupplierId,
        managedByFpoId,
        farmId: input.farmId || null,
        crop: input.crop,
        quantity: input.quantity,
        unit: input.unit,
        listingTier: input.listingTier,
        minOrderQty: input.minOrderQty,
        maxOrderQty: input.maxOrderQty,
        harvestDate: input.harvestDate,
        availableFrom: input.availableFrom,
        availableUntil: input.availableUntil,
        location: input.location,
        latitude: input.latitude,
        longitude: input.longitude,
        pickupPointName: input.pickupPointName,
        pickupInstructions: input.pickupInstructions,
        pickupLat: input.pickupLat,
        pickupLng: input.pickupLng,
        qualityGrade: input.qualityGrade,
        expectedPrice: input.expectedPrice,
        ...(input.bulkDiscountTiers !== undefined
          ? { bulkDiscountTiers: input.bulkDiscountTiers as unknown as Prisma.InputJsonValue }
          : {}),
        status: finalStatus,
      },
      include: {
        photos: true,
        supplier: {
          select: { id: true, name: true, location: true, verificationStatus: true },
        },
      },
    });

    if (input.latitude !== undefined && input.longitude !== undefined) {
      await geoService.syncProduceLocationGeo(produce.id, input.latitude, input.longitude);
    }
    if (input.pickupLat !== undefined && input.pickupLng !== undefined) {
      await geoService.syncProducePickupGeo(produce.id, input.pickupLat, input.pickupLng);
    }
    if (input.autoCreateSlots) {
      await slotsService.createDefaultSlotsIfEligible(produce);
    }

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.PRODUCE_CREATED,
      entityType: 'Produce',
      entityId: produce.id,
      metadata: {
        crop: produce.crop,
        quantity: produce.quantity,
        unit: produce.unit,
        listingTier: produce.listingTier,
        managedByFpoId,
      },
      req,
    });

    void analyticsService.trackEvent({
      eventName: 'produce_listed',
      userId: actorId,
      role: actorRole,
      entityType: 'Produce',
      entityId: produce.id,
      properties: { crop: produce.crop, quantity: produce.quantity, unit: produce.unit },
      requestId: (req as any)?.id ? String((req as any).id) : null,
    });

    return produce;
  }

  async update(
    produceId: string,
    actorId: string,
    actorRole: Role,
    body: Record<string, unknown>,
    req?: Request
  ) {
    const existingProduce = await prisma.produce.findUnique({ where: { id: produceId } });
    if (!existingProduce) {
      throw new Error('PRODUCE_NOT_FOUND');
    }

    let authorized = existingProduce.supplierId === actorId || existingProduce.managedByFpoId === actorId || actorRole === Role.ADMIN;
    if (!authorized && actorRole === Role.FPO) {
      const membership = await prisma.fpoMembership.findUnique({
        where: { fpoUserId_farmerUserId: { fpoUserId: actorId, farmerUserId: existingProduce.supplierId } },
      });
      authorized = Boolean(membership && membership.status === 'ACTIVE' && membership.canManageListings);
    }
    if (!authorized) {
      throw new Error('FORBIDDEN');
    }

    const {
      crop,
      quantity,
      harvestDate,
      location,
      qualityGrade,
      expectedPrice,
      status,
      latitude,
      longitude,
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
    } = body;
    const updateData: Record<string, unknown> = {};

    if (crop !== undefined) {
      if (!isNonEmptyString(crop)) throw new Error('VALIDATION:Invalid crop');
      updateData.crop = crop.trim();
    }
    if (quantity !== undefined) {
      if (!isPositiveFiniteNumber(quantity)) throw new Error('VALIDATION:Quantity must be a positive number');
      updateData.quantity = roundQuantity(quantity);
    }
    if (unit !== undefined) {
      if (typeof unit !== 'string' || !Object.values(ProduceUnit).includes(unit as ProduceUnit)) {
        throw new Error('VALIDATION:Invalid produce unit');
      }
      updateData.unit = unit;
    }
    if (listingTier !== undefined) {
      if (typeof listingTier !== 'string' || !Object.values(ListingTier).includes(listingTier as ListingTier)) {
        throw new Error('VALIDATION:Invalid listingTier');
      }
      updateData.listingTier = listingTier;
    }
    if (minOrderQty !== undefined) {
      if (!isPositiveFiniteNumber(minOrderQty)) throw new Error('VALIDATION:minOrderQty must be a positive number');
      updateData.minOrderQty = roundQuantity(minOrderQty);
    }
    if (maxOrderQty !== undefined) {
      const resolvedMin = (updateData.minOrderQty as number | undefined) ?? existingProduce.minOrderQty;
      if (maxOrderQty === null) {
        updateData.maxOrderQty = null;
      } else if (!isPositiveFiniteNumber(maxOrderQty) || roundQuantity(maxOrderQty) < resolvedMin) {
        throw new Error('VALIDATION:maxOrderQty must be >= minOrderQty');
      } else {
        updateData.maxOrderQty = roundQuantity(maxOrderQty);
      }
    }
    if (harvestDate !== undefined) {
      if (!isNonEmptyString(harvestDate)) throw new Error('VALIDATION:Invalid harvest date');
      const parsedDate = new Date(harvestDate);
      if (isNaN(parsedDate.getTime())) throw new Error('VALIDATION:Invalid harvest date');
      updateData.harvestDate = parsedDate;
    }
    if (availableFrom !== undefined) {
      if (availableFrom === null || availableFrom === '') {
        updateData.availableFrom = null;
      } else if (typeof availableFrom === 'string') {
        const parsed = new Date(availableFrom);
        if (isNaN(parsed.getTime())) throw new Error('VALIDATION:Invalid availableFrom date');
        updateData.availableFrom = parsed;
      } else {
        throw new Error('VALIDATION:Invalid availableFrom date');
      }
    }
    if (availableUntil !== undefined) {
      if (availableUntil === null || availableUntil === '') {
        updateData.availableUntil = null;
      } else if (typeof availableUntil === 'string') {
        const parsed = new Date(availableUntil);
        if (isNaN(parsed.getTime())) throw new Error('VALIDATION:Invalid availableUntil date');
        updateData.availableUntil = parsed;
      } else {
        throw new Error('VALIDATION:Invalid availableUntil date');
      }
    }
    const resultingFrom =
      updateData.availableFrom !== undefined ? (updateData.availableFrom as Date | null) : existingProduce.availableFrom;
    const resultingUntil =
      updateData.availableUntil !== undefined ? (updateData.availableUntil as Date | null) : existingProduce.availableUntil;
    if (resultingFrom && resultingUntil && resultingUntil < resultingFrom) {
      throw new Error('VALIDATION:availableUntil must be >= availableFrom');
    }

    if (location !== undefined) {
      if (!isNonEmptyString(location)) throw new Error('VALIDATION:Invalid location');
      updateData.location = location.trim();
    }
    if (pickupPointName !== undefined) {
      updateData.pickupPointName = isNonEmptyString(pickupPointName) ? pickupPointName.trim() : null;
    }
    if (pickupInstructions !== undefined) {
      updateData.pickupInstructions = isNonEmptyString(pickupInstructions) ? pickupInstructions.trim() : null;
    }
    if (qualityGrade !== undefined) {
      if (!isNonEmptyString(qualityGrade)) throw new Error('VALIDATION:Invalid quality grade');
      updateData.qualityGrade = qualityGrade.trim();
    }
    if (expectedPrice !== undefined) {
      if (!isPositiveFiniteNumber(expectedPrice)) throw new Error('VALIDATION:Expected price must be a positive number');
      updateData.expectedPrice = Math.round(expectedPrice * 100) / 100;
    }
    if (body.bulkDiscountTiers !== undefined) {
      const parsedTiers = validateBulkDiscountTiers(body.bulkDiscountTiers);
      if (parsedTiers.error) throw new Error(`VALIDATION:${parsedTiers.error}`);
      updateData.bulkDiscountTiers =
        parsedTiers.tiers === null ? Prisma.JsonNull : (parsedTiers.tiers as unknown as Prisma.InputJsonValue);
    }
    if (latitude !== undefined || longitude !== undefined) {
      if (!isValidCoordinates(latitude, longitude)) {
        throw new Error('VALIDATION:Invalid latitude/longitude coordinates');
      }
      updateData.latitude = latitude;
      updateData.longitude = longitude;
    }
    if (pickupLat !== undefined || pickupLng !== undefined) {
      if (!isValidCoordinates(pickupLat, pickupLng)) {
        throw new Error('VALIDATION:Invalid pickupLat/pickupLng coordinates');
      }
      updateData.pickupLat = pickupLat;
      updateData.pickupLng = pickupLng;
    }
    if (status !== undefined) {
      if (typeof status !== 'string' || !Object.values(ProduceStatus).includes(status as ProduceStatus)) {
        throw new Error('VALIDATION:Invalid status');
      }
      const resultingQuantity =
        updateData.quantity !== undefined ? (updateData.quantity as number) : existingProduce.quantity;
      if (status === 'AVAILABLE' && resultingQuantity <= 0) {
        throw new Error('VALIDATION:Cannot set status to AVAILABLE when quantity is zero');
      }
      if (status === 'AVAILABLE' && (ENV.REQUIRE_VERIFIED_FARMER_TO_PUBLISH || process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH === 'true')) {
        const owner = await prisma.user.findUnique({ where: { id: existingProduce.supplierId } });
        if (owner && owner.verificationStatus !== VerificationStatus.VERIFIED) {
          throw new Error('VERIFICATION_REQUIRED_TO_PUBLISH');
        }
      }
      if (status === 'SOLD') {
        const activeOrderCount = await prisma.order.count({
          where: { produceId, status: { notIn: ['DELIVERED', 'CANCELLED'] } },
        });
        if (activeOrderCount > 0) {
          throw new Error('VALIDATION:Cannot mark produce as SOLD while active orders are pending');
        }
      }
      updateData.status = status;
    }

    const updatedProduce = await prisma.produce.update({
      where: { id: produceId },
      data: updateData,
      include: {
        photos: { orderBy: { sortOrder: 'asc' } },
        supplier: { select: { id: true, name: true, location: true, verificationStatus: true } },
      },
    });

    if (latitude !== undefined && longitude !== undefined && isValidCoordinates(latitude, longitude)) {
      await geoService.syncProduceLocationGeo(produceId, latitude as number, longitude as number);
    }
    if (pickupLat !== undefined && pickupLng !== undefined && isValidCoordinates(pickupLat, pickupLng)) {
      await geoService.syncProducePickupGeo(produceId, pickupLat as number, pickupLng as number);
    }

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.PRODUCE_UPDATED,
      entityType: 'Produce',
      entityId: produceId,
      metadata: { updatedFields: Object.keys(updateData) },
      req,
    });

    return updatedProduce;
  }

  async delete(produceId: string, actorId: string, actorRole: Role, req?: Request) {
    const existingProduce = await prisma.produce.findUnique({ where: { id: produceId } });
    if (!existingProduce) {
      throw new Error('PRODUCE_NOT_FOUND');
    }

    let authorized = existingProduce.supplierId === actorId || existingProduce.managedByFpoId === actorId || actorRole === Role.ADMIN;
    if (!authorized && actorRole === Role.FPO) {
      const membership = await prisma.fpoMembership.findUnique({
        where: { fpoUserId_farmerUserId: { fpoUserId: actorId, farmerUserId: existingProduce.supplierId } },
      });
      authorized = Boolean(membership && membership.status === 'ACTIVE' && membership.canManageListings);
    }
    if (!authorized) {
      throw new Error('FORBIDDEN');
    }

    const orderCount = await prisma.order.count({ where: { produceId } });
    if (orderCount > 0) {
      throw new Error(
        'VALIDATION:Cannot delete produce with existing orders. You may update its status to SOLD or adjust quantity instead.'
      );
    }

    await prisma.produce.delete({ where: { id: produceId } });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.PRODUCE_DELETED,
      entityType: 'Produce',
      entityId: produceId,
      metadata: { crop: existingProduce.crop },
      req,
    });
  }
}

export const produceService = new ProduceService();
