import { ProduceStatus, RequirementStatus, Role, VerificationStatus } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { rankingService, RankingSortOption } from '../ai/ranking/ranking.service';
import { normalizeCrop, normalizeGrade } from '../../utils/validation';

export const PROTOTYPE_METADATA = {
  matchingType: 'MULTI_FACTOR_RANKING_ENGINE',
  prototypeNotice: 'Multi-factor ranked matching (distance, harvest freshness, Bayesian verified farmer rating, price fit).',
};

export class MatchesService {
  async getMatchesForUser(userId: string, userRole: Role, sortBy: RankingSortOption = 'recommended') {
    if (userRole === 'FARMER' || userRole === 'FPO') {
      const supplierProduce = await prisma.produce.findMany({
        where: {
          supplierId: userId,
          status: ProduceStatus.AVAILABLE,
          quantity: { gt: 0 },
        },
        include: {
          supplier: {
            select: { averageRating: true, ratingCount: true, verificationStatus: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (supplierProduce.length === 0) {
        return {
          matches: [],
          message: 'Multi-factor ranked matching active: no available produce to match.',
        };
      }

      const openRequirements = await prisma.requirement.findMany({
        where: {
          status: RequirementStatus.OPEN,
          quantity: { gt: 0 },
        },
        include: {
          buyer: { select: { id: true, name: true, location: true, averageRating: true, ratingCount: true } },
        },
      });

      const benchmarkMap = await rankingService.getCropBenchmarkMap(supplierProduce.map(p => p.crop));

      const matches = supplierProduce.map(produce => {
        const potentialReqs = openRequirements.filter(
          r =>
            normalizeCrop(r.crop) === normalizeCrop(produce.crop) &&
            normalizeGrade(r.qualityGrade) === normalizeGrade(produce.qualityGrade)
        );

        const rankedReqs = potentialReqs
          .map(r => {
            const ranked = rankingService.scoreCandidate({
              locationA: produce.location,
              locationB: r.deliveryLocation,
              harvestDate: produce.harvestDate,
              availableUntil: produce.availableUntil,
              averageRating: r.buyer.averageRating,
              ratingCount: r.buyer.ratingCount,
              supplierVerified: true,
              expectedPrice: produce.expectedPrice,
              benchmarkRupees: benchmarkMap.get(produce.crop.trim().toLowerCase()) ?? null,
              availableQuantity: produce.quantity,
              requestedQuantity: r.quantity,
            });
            return {
              requirementId: r.id,
              buyerName: r.buyer.name,
              deliveryLocation: r.deliveryLocation,
              requestedQuantity: r.quantity,
              rankingScore: ranked.rankingScore,
              scoreBreakdown: ranked.scoreBreakdown,
              explanationTags: ranked.explanationTags,
            };
          })
          .sort((a, b) => b.rankingScore - a.rankingScore);

        return {
          produceId: produce.id,
          crop: produce.crop,
          qualityGrade: produce.qualityGrade,
          availableQuantity: produce.quantity,
          price: produce.expectedPrice,
          matchedRequirements: rankedReqs,
        };
      });

      return { matches, message: 'Multi-factor ranked matches computed' };
    }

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
        buyer: { select: { id: true, name: true, location: true, latitude: true, longitude: true } },
      },
    });

    if (openRequirements.length === 0) {
      return {
        matches: [],
        message: 'Multi-factor ranked matching active: no open requirements to match.',
      };
    }

    const matchingProduce = await prisma.produce.findMany({
      where: {
        status: ProduceStatus.AVAILABLE,
        quantity: { gt: 0 },
      },
      include: {
        supplier: {
          select: {
            id: true,
            name: true,
            location: true,
            latitude: true,
            longitude: true,
            averageRating: true,
            ratingCount: true,
            verificationStatus: true,
          },
        },
      },
    });

    const benchmarkMap = await rankingService.getCropBenchmarkMap(matchingProduce.map(p => p.crop));

    const matches = openRequirements.map(r => {
      const potentialProduce = matchingProduce.filter(
        p =>
          normalizeCrop(p.crop) === normalizeCrop(r.crop) &&
          normalizeGrade(p.qualityGrade) === normalizeGrade(r.qualityGrade)
      );

      const rankedProduce = potentialProduce
        .map(p => {
          const ranked = rankingService.scoreCandidate({
            fromLat: r.buyer.latitude,
            fromLng: r.buyer.longitude,
            toLat: p.latitude ?? p.supplier.latitude,
            toLng: p.longitude ?? p.supplier.longitude,
            locationA: r.deliveryLocation,
            locationB: p.location,
            harvestDate: p.harvestDate,
            availableUntil: p.availableUntil,
            averageRating: p.supplier.averageRating,
            ratingCount: p.supplier.ratingCount,
            supplierVerified: p.supplier.verificationStatus === VerificationStatus.VERIFIED,
            expectedPrice: p.expectedPrice,
            benchmarkRupees: benchmarkMap.get(p.crop.trim().toLowerCase()) ?? null,
            availableQuantity: p.quantity,
            requestedQuantity: r.quantity,
          });
          return {
            produceId: p.id,
            supplierName: p.supplier.name,
            supplierVerified: p.supplier.verificationStatus === VerificationStatus.VERIFIED,
            supplierRating: p.supplier.averageRating,
            supplierRatingCount: p.supplier.ratingCount,
            location: p.location,
            availableQuantity: p.quantity,
            price: p.expectedPrice,
            rankingScore: ranked.rankingScore,
            scoreBreakdown: ranked.scoreBreakdown,
            explanationTags: ranked.explanationTags,
          };
        })
        .sort((a, b) => {
          if (sortBy === 'price_asc') return a.price - b.price || b.rankingScore - a.rankingScore;
          if (sortBy === 'rating') return b.supplierRating - a.supplierRating || b.rankingScore - a.rankingScore;
          if (sortBy === 'freshness') return b.scoreBreakdown.freshnessScore - a.scoreBreakdown.freshnessScore || b.rankingScore - a.rankingScore;
          return b.rankingScore - a.rankingScore;
        });

      return {
        requirementId: r.id,
        crop: r.crop,
        qualityGrade: r.qualityGrade,
        buyerName: r.buyer.name,
        requestedQuantity: r.quantity,
        matchedProduce: rankedProduce,
      };
    });

    return { matches, message: 'Multi-factor ranked matches computed' };
  }
}

export const matchesService = new MatchesService();
