import { ProduceStatus, RequirementStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { normalizeCrop, normalizeGrade } from '../../utils/validation';

export const PROTOTYPE_METADATA = {
  matchingType: 'SIMULATED_DETERMINISTIC_PROTOTYPE',
  prototypeNotice: 'Deterministic prototype matching (case-insensitive crop & normalized grade). Not a live ML model.',
};

export class MatchesService {
  async getMatchesForUser(userId: string, userRole: Role) {
    if (userRole === 'FARMER' || userRole === 'FPO') {
      const supplierProduce = await prisma.produce.findMany({
        where: {
          supplierId: userId,
          status: ProduceStatus.AVAILABLE,
          quantity: { gt: 0 },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (supplierProduce.length === 0) {
        return {
          matches: [],
          message: 'Simulated deterministic matching (Prototype): No available produce to match.',
        };
      }

      const openRequirements = await prisma.requirement.findMany({
        where: {
          status: RequirementStatus.OPEN,
          quantity: { gt: 0 },
        },
        include: {
          buyer: { select: { id: true, name: true, location: true } },
        },
      });

      const matches = supplierProduce.map(produce => {
        const potentialReqs = openRequirements.filter(
          r =>
            normalizeCrop(r.crop) === normalizeCrop(produce.crop) &&
            normalizeGrade(r.qualityGrade) === normalizeGrade(produce.qualityGrade)
        );

        return {
          produceId: produce.id,
          crop: produce.crop,
          qualityGrade: produce.qualityGrade,
          availableQuantity: produce.quantity,
          price: produce.expectedPrice,
          matchedRequirements: potentialReqs.map(r => ({
            requirementId: r.id,
            buyerName: r.buyer.name,
            deliveryLocation: r.deliveryLocation,
            requestedQuantity: r.quantity,
          })),
        };
      });

      return { matches, message: 'Simulated deterministic matching (Prototype)' };
    }

    // BUYER or ADMIN behavior
    const requirementWhere: { status: RequirementStatus; quantity: { gt: number }; buyerId?: string } = {
      status: RequirementStatus.OPEN,
      quantity: { gt: 0 },
    };
    if (userRole !== 'ADMIN') {
      requirementWhere.buyerId = userId;
    }

    const openRequirements = await prisma.requirement.findMany({
      where: requirementWhere,
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { id: true, name: true, location: true } },
      },
    });

    if (openRequirements.length === 0) {
      return {
        matches: [],
        message: 'Simulated deterministic matching (Prototype): No open requirements to match.',
      };
    }

    const matchingProduce = await prisma.produce.findMany({
      where: {
        status: ProduceStatus.AVAILABLE,
        quantity: { gt: 0 },
      },
      include: {
        supplier: { select: { id: true, name: true, location: true } },
      },
    });

    const matches = openRequirements.map(r => {
      const potentialProduce = matchingProduce.filter(
        p =>
          normalizeCrop(p.crop) === normalizeCrop(r.crop) &&
          normalizeGrade(p.qualityGrade) === normalizeGrade(r.qualityGrade)
      );

      return {
        requirementId: r.id,
        crop: r.crop,
        qualityGrade: r.qualityGrade,
        buyerName: r.buyer.name,
        requestedQuantity: r.quantity,
        matchedProduce: potentialProduce.map(p => ({
          produceId: p.id,
          supplierName: p.supplier.name,
          location: p.location,
          availableQuantity: p.quantity,
          price: p.expectedPrice,
        })),
      };
    });

    return { matches, message: 'Simulated deterministic matching (Prototype)' };
  }
}

export const matchesService = new MatchesService();
