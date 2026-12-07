import { Request } from 'express';
import { AuditAction, RequirementStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { isNonEmptyString, isPositiveFiniteNumber, roundQuantity } from '../../utils/validation';

export class RequirementsService {
  async listOpen(userId: string, role: Role) {
    const whereClause: { status: RequirementStatus; buyerId?: string } = { status: RequirementStatus.OPEN };
    if (role === 'BUYER') {
      whereClause.buyerId = userId;
    }

    return await prisma.requirement.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: {
          select: { id: true, name: true, location: true },
        },
      },
    });
  }

  async listMine(buyerId: string) {
    return await prisma.requirement.findMany({
      where: { buyerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getById(reqId: string, userId: string, role: Role) {
    const requirement = await prisma.requirement.findUnique({
      where: { id: reqId },
      include: {
        buyer: {
          select: { id: true, name: true, location: true },
        },
      },
    });
    if (!requirement) throw new Error('NOT_FOUND');
    if (role === 'BUYER' && requirement.buyerId !== userId) {
      throw new Error('FORBIDDEN');
    }
    return requirement;
  }

  async create(
    buyerId: string,
    input: { crop: string; quantity: number; qualityGrade: string; deliveryLocation: string },
    req?: Request
  ) {
    const requirement = await prisma.requirement.create({
      data: {
        buyerId,
        crop: input.crop,
        quantity: roundQuantity(input.quantity),
        qualityGrade: input.qualityGrade,
        deliveryLocation: input.deliveryLocation,
        status: RequirementStatus.OPEN,
      },
    });

    await auditService.record({
      actorId: buyerId,
      actorRole: Role.BUYER,
      action: AuditAction.REQUIREMENT_CREATED,
      entityType: 'Requirement',
      entityId: requirement.id,
      metadata: { crop: requirement.crop, quantity: requirement.quantity, qualityGrade: requirement.qualityGrade },
      req,
    });

    return requirement;
  }

  async update(reqId: string, actorId: string, actorRole: Role, body: Record<string, unknown>) {
    const existingReq = await prisma.requirement.findUnique({ where: { id: reqId } });
    if (!existingReq) throw new Error('NOT_FOUND');
    if (existingReq.buyerId !== actorId && actorRole !== 'ADMIN') throw new Error('FORBIDDEN');

    const { crop, quantity, qualityGrade, deliveryLocation, status } = body;
    const updateData: Record<string, unknown> = {};

    if (crop !== undefined) {
      if (!isNonEmptyString(crop)) throw new Error('VALIDATION:Invalid crop');
      updateData.crop = crop.trim();
    }
    if (quantity !== undefined) {
      if (!isPositiveFiniteNumber(quantity)) throw new Error('VALIDATION:Quantity must be a positive number');
      updateData.quantity = roundQuantity(quantity);
    }
    if (qualityGrade !== undefined) {
      if (!isNonEmptyString(qualityGrade)) throw new Error('VALIDATION:Invalid quality grade');
      updateData.qualityGrade = qualityGrade.trim();
    }
    if (deliveryLocation !== undefined) {
      if (!isNonEmptyString(deliveryLocation)) throw new Error('VALIDATION:Invalid delivery location');
      updateData.deliveryLocation = deliveryLocation.trim();
    }
    if (status !== undefined) {
      if (typeof status !== 'string' || !Object.values(RequirementStatus).includes(status as RequirementStatus)) {
        throw new Error('VALIDATION:Invalid status');
      }
      updateData.status = status;
    }

    return await prisma.requirement.update({
      where: { id: reqId },
      data: updateData,
    });
  }

  async delete(reqId: string, actorId: string, actorRole: Role) {
    const existingReq = await prisma.requirement.findUnique({ where: { id: reqId } });
    if (!existingReq) throw new Error('NOT_FOUND');
    if (existingReq.buyerId !== actorId && actorRole !== 'ADMIN') throw new Error('FORBIDDEN');

    const orderCount = await prisma.order.count({ where: { requirementId: reqId } });
    if (orderCount > 0) {
      throw new Error('VALIDATION:Cannot delete requirement with existing orders.');
    }

    await prisma.requirement.delete({ where: { id: reqId } });
  }
}

export const requirementsService = new RequirementsService();
