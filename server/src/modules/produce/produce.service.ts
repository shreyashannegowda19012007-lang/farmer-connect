import { Request } from 'express';
import { AuditAction, ProduceStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { geoService } from '../geo/geo.service';
import { applyProduceFilters, ProduceFilters } from './produce.validators';
import {
  isNonEmptyString,
  isPositiveFiniteNumber,
  isValidCoordinates,
  roundQuantity,
} from '../../utils/validation';

export class ProduceService {
  async listAvailable(filters: ProduceFilters) {
    const rawProduce = await prisma.produce.findMany({
      where: { status: ProduceStatus.AVAILABLE, quantity: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: {
          select: { id: true, name: true, location: true },
        },
      },
    });
    return applyProduceFilters(rawProduce, filters);
  }

  async listMine(supplierId: string, filters: ProduceFilters) {
    const rawProduce = await prisma.produce.findMany({
      where: { supplierId },
      orderBy: { createdAt: 'desc' },
    });
    return applyProduceFilters(rawProduce, filters);
  }

  async getById(produceId: string) {
    return await prisma.produce.findUnique({
      where: { id: produceId },
      include: {
        supplier: {
          select: { id: true, name: true, location: true },
        },
      },
    });
  }

  async create(
    supplierId: string,
    actorRole: Role,
    input: {
      crop: string;
      quantity: number;
      harvestDate: Date;
      location: string;
      qualityGrade: string;
      expectedPrice: number;
      latitude?: number;
      longitude?: number;
      farmId?: string;
    },
    req?: Request
  ) {
    if (input.farmId) {
      const farm = await prisma.farm.findUnique({ where: { id: input.farmId } });
      if (!farm || (farm.ownerId !== supplierId && actorRole !== 'ADMIN')) {
        throw new Error('INVALID_FARM');
      }
    }

    const produce = await prisma.produce.create({
      data: {
        supplierId,
        farmId: input.farmId || null,
        crop: input.crop,
        quantity: input.quantity,
        harvestDate: input.harvestDate,
        location: input.location,
        latitude: input.latitude,
        longitude: input.longitude,
        qualityGrade: input.qualityGrade,
        expectedPrice: input.expectedPrice,
        status: ProduceStatus.AVAILABLE,
      },
    });

    if (input.latitude !== undefined && input.longitude !== undefined) {
      await geoService.syncProduceLocationGeo(produce.id, input.latitude, input.longitude);
    }

    await auditService.record({
      actorId: supplierId,
      actorRole,
      action: AuditAction.PRODUCE_CREATED,
      entityType: 'Produce',
      entityId: produce.id,
      metadata: { crop: produce.crop, quantity: produce.quantity, expectedPrice: produce.expectedPrice },
      req,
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

    if (existingProduce.supplierId !== actorId && actorRole !== 'ADMIN') {
      throw new Error('FORBIDDEN');
    }

    const { crop, quantity, harvestDate, location, qualityGrade, expectedPrice, status, latitude, longitude } = body;
    const updateData: Record<string, unknown> = {};

    if (crop !== undefined) {
      if (!isNonEmptyString(crop)) throw new Error('VALIDATION:Invalid crop');
      updateData.crop = crop.trim();
    }
    if (quantity !== undefined) {
      if (!isPositiveFiniteNumber(quantity)) throw new Error('VALIDATION:Quantity must be a positive number');
      updateData.quantity = roundQuantity(quantity);
    }
    if (harvestDate !== undefined) {
      if (!isNonEmptyString(harvestDate)) throw new Error('VALIDATION:Invalid harvest date');
      const parsedDate = new Date(harvestDate);
      if (isNaN(parsedDate.getTime())) throw new Error('VALIDATION:Invalid harvest date');
      updateData.harvestDate = parsedDate;
    }
    if (location !== undefined) {
      if (!isNonEmptyString(location)) throw new Error('VALIDATION:Invalid location');
      updateData.location = location.trim();
    }
    if (qualityGrade !== undefined) {
      if (!isNonEmptyString(qualityGrade)) throw new Error('VALIDATION:Invalid quality grade');
      updateData.qualityGrade = qualityGrade.trim();
    }
    if (expectedPrice !== undefined) {
      if (!isPositiveFiniteNumber(expectedPrice)) throw new Error('VALIDATION:Expected price must be a positive number');
      updateData.expectedPrice = Math.round(expectedPrice * 100) / 100;
    }
    if (latitude !== undefined || longitude !== undefined) {
      if (!isValidCoordinates(latitude, longitude)) {
        throw new Error('VALIDATION:Invalid latitude/longitude coordinates');
      }
      updateData.latitude = latitude;
      updateData.longitude = longitude;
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
    });

    if (latitude !== undefined && longitude !== undefined && isValidCoordinates(latitude, longitude)) {
      await geoService.syncProduceLocationGeo(produceId, latitude as number, longitude as number);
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

    if (existingProduce.supplierId !== actorId && actorRole !== 'ADMIN') {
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
