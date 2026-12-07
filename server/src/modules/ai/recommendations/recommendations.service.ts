import { RecommendationType, Role } from '@prisma/client';
import { prisma } from '../../../infra/prisma';
import { ensureRedisConnected, getJson, getRedisClient, setJson } from '../../../infra/redis';
import { enqueueNotification } from '../../../infra/queues';
import { forecastingService } from '../forecasting/forecasting.service';
import { rankingService } from '../ranking/ranking.service';

const RECO_CACHE_TTL_SEC = 900; // 15 minutes

async function invalidateUserRecoCache(userId: string) {
  try {
    if (await ensureRedisConnected()) {
      await getRedisClient().del(`reco:${userId}`);
    }
  } catch {
    // Non-fatal
  }
}

export class RecommendationsService {
  async generateForUser(userId: string, role: Role) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 3600_000);
    const createdItems: Array<{
      type: RecommendationType;
      title: string;
      body: string;
      entityType?: string;
      entityId?: string;
      score: number;
      reasonTags: string[];
    }> = [];

    if (role === Role.FARMER || role === Role.FPO) {
      const myProduce = await prisma.produce.findMany({
        where: { supplierId: userId, status: 'AVAILABLE', quantity: { gt: 0 } },
        take: 4,
      });

      const benchmarkMap = await rankingService.getCropBenchmarkMap(
        myProduce.map(p => p.crop).concat(['Tomato', 'Onion', 'Mango'])
      );

      for (const p of myProduce) {
        const medianRupees = benchmarkMap.get(p.crop.trim().toLowerCase());
        if (medianRupees && Math.abs(p.expectedPrice - medianRupees) / medianRupees > 0.15) {
          const direction = p.expectedPrice > medianRupees ? 'above' : 'below';
          createdItems.push({
            type: RecommendationType.CROP_LISTING_PRICE,
            title: `Adjust ${p.crop} listing price toward ₹${Math.round(medianRupees)}/kg`,
            body: `Your listing at ₹${p.expectedPrice}/kg is >15% ${direction} the 30-day regional median (₹${medianRupees.toFixed(2)}/kg). Optimizing pricing increases corridor conversion.`,
            entityType: 'Produce',
            entityId: p.id,
            score: 91.5,
            reasonTags: ['Price Guidance', 'Median Comparison'],
          });
        }
      }

      const forecast = await forecastingService.getDemandForecast({ crop: 'Tomato', horizonDays: 7 });
      createdItems.push({
        type: RecommendationType.DEMAND_OPPORTUNITY,
        title: `NH275 Demand Alert: ${forecast.crop}`,
        body: `${forecast.summary.recommendedListingWindow}. Expected 7d demand gap: ${forecast.summary.supplyGapKg} kg.`,
        entityType: 'Forecast',
        score: 86.0,
        reasonTags: ['NH275 Demand', 'Seasonal Trend'],
      });
    } else if (role === Role.TRAVELLER) {
      const corridorProduce = await prisma.produce.findMany({
        where: { status: 'AVAILABLE', quantity: { gt: 0 } },
        include: {
          supplier: { select: { name: true, averageRating: true, ratingCount: true, verificationStatus: true } },
        },
        take: 15,
      });
      const benchmarkMap = await rankingService.getCropBenchmarkMap(corridorProduce.map(p => p.crop));
      const ranked = corridorProduce
        .map(p => ({
          produce: p,
          score: rankingService.scoreCandidate({
            harvestDate: p.harvestDate,
            availableUntil: p.availableUntil,
            averageRating: p.supplier.averageRating,
            ratingCount: p.supplier.ratingCount,
            supplierVerified: p.supplier.verificationStatus === 'VERIFIED',
            expectedPrice: p.expectedPrice,
            benchmarkRupees: benchmarkMap.get(p.crop.trim().toLowerCase()) ?? null,
            availableQuantity: p.quantity,
          }),
        }))
        .sort((a, b) => b.score.rankingScore - a.score.rankingScore);

      for (const top of ranked.slice(0, 2)) {
        createdItems.push({
          type: RecommendationType.CORRIDOR_PRODUCE,
          title: `Top NH275 Pick: ${top.produce.crop} (${top.produce.location})`,
          body: `Score ${top.score.rankingScore}/100 · ₹${top.produce.expectedPrice}/${top.produce.unit} from ${top.produce.supplier.name}.`,
          entityType: 'Produce',
          entityId: top.produce.id,
          score: top.score.rankingScore,
          reasonTags: top.score.explanationTags.length ? top.score.explanationTags : ['Fresh Harvest'],
        });
      }
    } else if (role === Role.BUYER) {
      const pastOrders = await prisma.order.findMany({
        where: { buyerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 3,
        include: { produce: { select: { crop: true } } },
      });
      const targetCrop = pastOrders[0]?.produce?.crop || 'Tomato';
      const freshMatch = await prisma.produce.findFirst({
        where: {
          status: 'AVAILABLE',
          quantity: { gt: 0 },
          crop: { equals: targetCrop, mode: 'insensitive' },
        },
        include: { supplier: { select: { name: true, averageRating: true } } },
        orderBy: { harvestDate: 'desc' },
      });
      if (freshMatch) {
        createdItems.push({
          type: RecommendationType.REORDER_SUGGESTION,
          title: `Fresh ${freshMatch.crop} available from ${freshMatch.supplier.name}`,
          body: `${freshMatch.quantity} ${freshMatch.unit} @ ₹${freshMatch.expectedPrice} in ${freshMatch.location}.`,
          entityType: 'Produce',
          entityId: freshMatch.id,
          score: 88.5,
          reasonTags: ['Order History Match', 'Fresh Harvest'],
        });
      }
    }

    if (createdItems.length > 0) {
      await prisma.userRecommendation.createMany({
        data: createdItems.map(item => ({
          userId,
          type: item.type,
          title: item.title,
          body: item.body,
          entityType: item.entityType || null,
          entityId: item.entityId || null,
          score: item.score,
          reasonTags: item.reasonTags,
          expiresAt,
        })),
      });
    }

    return await prisma.userRecommendation.findMany({
      where: { userId, dismissedAt: null, expiresAt: { gt: now } },
      orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
      take: 6,
    });
  }

  async getMyRecommendations(userId: string, role: Role) {
    const cacheKey = `reco:${userId}`;
    const cached = await getJson<any[]>(cacheKey);
    if (cached && cached.length > 0) {
      return cached;
    }

    const now = new Date();
    let recs = await prisma.userRecommendation.findMany({
      where: { userId, dismissedAt: null, expiresAt: { gt: now } },
      orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
      take: 6,
    });

    if (recs.length === 0) {
      recs = await this.generateForUser(userId, role);
    }

    await setJson(cacheKey, recs, RECO_CACHE_TTL_SEC);
    return recs;
  }

  async dismiss(id: string, userId: string) {
    const existing = await prisma.userRecommendation.findUnique({ where: { id } });
    if (!existing) throw new Error('RECOMMENDATION_NOT_FOUND');
    if (existing.userId !== userId) throw new Error('FORBIDDEN');

    const updated = await prisma.userRecommendation.update({
      where: { id },
      data: { dismissedAt: new Date() },
    });
    await invalidateUserRecoCache(userId);
    return updated;
  }

  async markClicked(id: string, userId: string) {
    const existing = await prisma.userRecommendation.findUnique({ where: { id } });
    if (!existing) throw new Error('RECOMMENDATION_NOT_FOUND');
    if (existing.userId !== userId) throw new Error('FORBIDDEN');

    const updated = await prisma.userRecommendation.update({
      where: { id },
      data: { clickedAt: new Date() },
    });
    await invalidateUserRecoCache(userId);
    return updated;
  }

  async dispatchBatchDigests(): Promise<{ dispatched: number }> {
    const users = await prisma.user.findMany({
      where: { deletedAt: null, isSuspended: false, role: { in: [Role.FARMER, Role.FPO, Role.TRAVELLER, Role.BUYER] } },
      take: 25,
      select: { id: true, role: true },
    });
    let dispatched = 0;
    for (const u of users) {
      const recs = await this.getMyRecommendations(u.id, u.role);
      if (recs.length > 0) {
        await enqueueNotification({
          type: 'PERSONALISED_RECOMMENDATION',
          recipientId: u.id,
          message: `${recs[0].title}: ${recs[0].body}`,
        });
        dispatched += 1;
      }
    }
    return { dispatched };
  }
}

export const recommendationsService = new RecommendationsService();
