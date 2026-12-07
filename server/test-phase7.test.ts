import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { OrderStatus, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, resetRedisTestCounters } from './src/infra/redis';
import { forecastingService } from './src/modules/ai/forecasting/forecasting.service';

describe('Phase 7: Event Analytics, Warehouse Export, Vision AI, Forecasting, Ranking, Grounded Assistant & Evaluations', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdReqIds: string[] = [];
  const createdOrderIds: string[] = [];
  const uploadedQualityKeys: string[] = [];

  let adminId: string;
  let adminToken: string;

  const signToken = (id: string) =>
    jwt.sign({ userId: id }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '1h' });

  beforeAll(async () => {
    await resetRedisTestCounters('reco:');
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seeded admin user missing');
    adminId = admin.id;
    adminToken = signToken(admin.id);
  });

  afterAll(async () => {
    for (const relKey of uploadedQualityKeys) {
      const fullPath = path.resolve(__dirname, 'uploads/public', relKey);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    }

    if (createdOrderIds.length) {
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdReqIds.length) {
      await prisma.requirement.deleteMany({ where: { id: { in: createdReqIds } } });
    }
    if (createdProduceIds.length) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdUserIds.length) {
      await prisma.qualityAssessment.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.userRecommendation.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.assistantConversation.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.notificationLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.analyticsEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.marketPricePoint.deleteMany({ where: { source: 'PLATFORM_ORDER' } });
    await resetRedisTestCounters('reco:');

    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
  });

  it('assesses real produce images with Sharp fallback, rejects spoofed non-images, persists QualityAssessment & tracks ground truth', async () => {
    const suffix = crypto.randomBytes(3).toString('hex');
    const farmer = await prisma.user.create({
      data: {
        email: `p7-vis-${suffix}@test.com`,
        name: 'Vision Farmer',
        role: Role.FARMER,
        location: 'Mandya',
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    createdUserIds.push(farmer.id);
    const token = signToken(farmer.id);

    // 1. Magic-byte rejection on spoofed non-image bytes
    const invalidRes = await request(app)
      .post('/api/ai/quality/assess')
      .set('Authorization', `Bearer ${token}`)
      .attach('image', Buffer.from('not-a-real-png-buffer'), 'spoof.png');
    expect(invalidRes.status).toBe(400);

    // 2. Real high-res vivid red PNG vs dim low-res dark PNG
    const goodPng = await sharp({
      create: { width: 420, height: 420, channels: 3, background: { r: 220, g: 45, b: 35 } },
    })
      .png()
      .toBuffer();
    const dimPng = await sharp({
      create: { width: 24, height: 24, channels: 3, background: { r: 25, g: 25, b: 25 } },
    })
      .png()
      .toBuffer();

    const goodRes = await request(app)
      .post('/api/ai/quality/assess')
      .set('Authorization', `Bearer ${token}`)
      .field('cropHint', 'Tomato')
      .attach('image', goodPng, 'fresh-tomato.png');
    expect(goodRes.status).toBe(201);
    const goodAssessment = goodRes.body.data.assessment;
    if (goodAssessment.imageStorageKey) uploadedQualityKeys.push(goodAssessment.imageStorageKey);

    expect(goodAssessment.predictedCrop).toBe('Tomato');
    expect(goodAssessment.mode).toBe('FALLBACK_SIMULATION');
    expect(goodAssessment.provider).toBe('sharp-heuristic-v1');
    expect(goodRes.body.data.fallbackUsed).toBe(true);

    const dimRes = await request(app)
      .post('/api/ai/quality/assess')
      .set('Authorization', `Bearer ${token}`)
      .field('cropHint', 'Tomato')
      .attach('image', dimPng, 'dark-sample.png');
    expect(dimRes.status).toBe(201);
    const dimAssessment = dimRes.body.data.assessment;
    if (dimAssessment.imageStorageKey) uploadedQualityKeys.push(dimAssessment.imageStorageKey);

    expect(goodAssessment.freshnessScore).toBeGreaterThan(dimAssessment.freshnessScore);

    // 3. History + Admin ground truth tracking
    const histRes = await request(app)
      .get('/api/ai/quality/history')
      .set('Authorization', `Bearer ${token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.assessments.length).toBeGreaterThanOrEqual(2);

    const gtRes = await request(app)
      .patch(`/api/ai/quality/${goodAssessment.id}/ground-truth`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ groundTruthGrade: 'A' });
    expect(gtRes.status).toBe(200);
    expect(gtRes.body.data.assessment.groundTruthGrade).toBe('A');

    // 4. Verify graceful failover when hosted Vision API is selected but key missing / fails
    const prevVisProvider = ENV.AI_VISION_PROVIDER;
    try {
      ENV.AI_VISION_PROVIDER = 'gemini';
      const failoverRes = await request(app)
        .post('/api/ai/quality/assess')
        .set('Authorization', `Bearer ${token}`)
        .field('cropHint', 'Tomato')
        .attach('image', goodPng, 'failover-tomato.png');
      expect(failoverRes.status).toBe(201);
      expect(failoverRes.body.data.fallbackUsed).toBe(true);
      expect(failoverRes.body.data.assessment.mode).toBe('FALLBACK_SIMULATION');
      if (failoverRes.body.data.assessment.imageStorageKey) {
        uploadedQualityKeys.push(failoverRes.body.data.assessment.imageStorageKey);
      }
    } finally {
      ENV.AI_VISION_PROVIDER = prevVisProvider;
    }
  });

  it('computes Statistical Price Guidance & Demand Forecast from 60-day history and falls back cleanly on unseen crops', async () => {
    const priceRes = await request(app)
      .get('/api/ai/price-guidance?crop=Tomato&region=Bengaluru')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(priceRes.status).toBe(200);
    expect(priceRes.body.data.mode).toBe('STATISTICAL_MODEL');
    expect(priceRes.body.data.sampleCount).toBeGreaterThanOrEqual(14);
    expect(priceRes.body.data.historySeries.length).toBeGreaterThan(0);
    expect(priceRes.body.data.forecastSeries.length).toBe(7);
    const band = priceRes.body.data.metrics.iqrBandPaise;
    expect(band.min).toBeLessThanOrEqual(band.recommended);
    expect(band.recommended).toBeLessThanOrEqual(band.max);

    const demandRes = await request(app)
      .get('/api/ai/demand-forecast?crop=Tomato&horizonDays=14&corridorCode=BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(demandRes.status).toBe(200);
    expect(demandRes.body.data.mode).toBe('STATISTICAL_MODEL');
    expect(demandRes.body.data.dailyForecast.length).toBe(14);
    expect(Array.isArray(demandRes.body.data.factors)).toBe(true);

    // Unseen crop triggers graceful FALLBACK_SIMULATION mode
    const unseenRes = await request(app)
      .get('/api/ai/price-guidance?crop=ExoticRambutanP7')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unseenRes.status).toBe(200);
    expect(unseenRes.body.data.mode).toBe('FALLBACK_SIMULATION');
    expect(unseenRes.body.data.disclosure).toMatch(/Insufficient market history/i);
  });

  it('ranks corridor & B2B match candidates by composite score (verified, rating, freshness, price, detour) and supports sortBy', async () => {
    const suffix = crypto.randomBytes(3).toString('hex');

    const [topFarmer, lowFarmer, buyer] = await Promise.all([
      prisma.user.create({
        data: {
          email: `p7-topf-${suffix}@test.com`,
          name: 'Verified Top Farmer',
          role: Role.FARMER,
          location: 'Channapatna',
          latitude: 12.6518,
          longitude: 77.2066,
          verificationStatus: VerificationStatus.VERIFIED,
          averageRating: 4.9,
          ratingCount: 25,
        },
      }),
      prisma.user.create({
        data: {
          email: `p7-lowf-${suffix}@test.com`,
          name: 'Unverified Overpriced Farmer',
          role: Role.FARMER,
          location: 'Remote Hill',
          latitude: 12.82,
          longitude: 77.12,
          verificationStatus: VerificationStatus.UNVERIFIED,
          averageRating: 5.0,
          ratingCount: 1, // Single rating tested against Bayesian smoothing!
        },
      }),
      prisma.user.create({
        data: {
          email: `p7-rankbuyer-${suffix}@test.com`,
          name: 'Rank Buyer',
          role: Role.BUYER,
          location: 'Channapatna',
          latitude: 12.6518,
          longitude: 77.2066,
        },
      }),
    ]);
    createdUserIds.push(topFarmer.id, lowFarmer.id, buyer.id);

    const topProduce = await prisma.produce.create({
      data: {
        supplierId: topFarmer.id,
        crop: 'Tomato',
        quantity: 60,
        harvestDate: new Date(),
        location: 'Channapatna Highway',
        latitude: 12.6518,
        longitude: 77.2066,
        pickupLat: 12.6518,
        pickupLng: 77.2066,
        qualityGrade: 'Grade A',
        expectedPrice: 27,
      },
    });
    const lowProduce = await prisma.produce.create({
      data: {
        supplierId: lowFarmer.id,
        crop: 'Tomato',
        quantity: 5,
        harvestDate: new Date(Date.now() - 14 * 86400_000),
        location: 'Far Off Route',
        latitude: 12.82,
        longitude: 77.12,
        pickupLat: 12.82,
        pickupLng: 77.12,
        qualityGrade: 'Grade A',
        expectedPrice: 55,
      },
    });
    createdProduceIds.push(topProduce.id, lowProduce.id);

    await prisma.$executeRaw`
      UPDATE "Produce"
      SET "locationGeo" = ST_SetSRID(ST_MakePoint(${topProduce.longitude}, ${topProduce.latitude}), 4326)::geography,
          "pickupGeo" = ST_SetSRID(ST_MakePoint(${topProduce.pickupLng}, ${topProduce.pickupLat}), 4326)::geography
      WHERE "id" = ${topProduce.id}
    `;
    await prisma.$executeRaw`
      UPDATE "Produce"
      SET "locationGeo" = ST_SetSRID(ST_MakePoint(${lowProduce.longitude}, ${lowProduce.latitude}), 4326)::geography,
          "pickupGeo" = ST_SetSRID(ST_MakePoint(${lowProduce.pickupLng}, ${lowProduce.pickupLat}), 4326)::geography
      WHERE "id" = ${lowProduce.id}
    `;

    // Corridor ranking check
    const corridorRes = await request(app)
      .post('/api/geo/corridor-search')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        originLat: 12.9716,
        originLng: 77.5946,
        destinationLat: 12.2958,
        destinationLng: 76.6394,
        corridorRadiusKm: 40,
        crop: 'Tomato',
        sortBy: 'recommended',
      });
    expect(corridorRes.status).toBe(200);
    const rankedList = corridorRes.body.data.produce as Array<any>;
    const topIdx = rankedList.findIndex(p => p.id === topProduce.id);
    const lowIdx = rankedList.findIndex(p => p.id === lowProduce.id);
    expect(topIdx).toBeGreaterThanOrEqual(0);
    expect(lowIdx).toBeGreaterThan(topIdx);
    expect(rankedList[topIdx].rankingScore).toBeGreaterThan(rankedList[lowIdx].rankingScore);
    expect(rankedList[topIdx].explanationTags).toContain('Verified KYC');

    // B2B Matches ranking check
    const reqRow = await prisma.requirement.create({
      data: {
        buyerId: buyer.id,
        crop: 'Tomato',
        quantity: 20,
        qualityGrade: 'Grade A',
        deliveryLocation: 'Channapatna',
      },
    });
    createdReqIds.push(reqRow.id);

    const b2bMatches = await request(app)
      .get('/api/matches?sortBy=recommended')
      .set('Authorization', `Bearer ${signToken(buyer.id)}`);
    expect(b2bMatches.status).toBe(200);
    expect(b2bMatches.body.data.matchingType).toBe('MULTI_FACTOR_RANKING_ENGINE');
    const matchedProduce = b2bMatches.body.data.matches[0].matchedProduce as Array<any>;
    const b2bTopIdx = matchedProduce.findIndex(m => m.produceId === topProduce.id);
    const b2bLowIdx = matchedProduce.findIndex(m => m.produceId === lowProduce.id);
    expect(b2bTopIdx).toBeGreaterThanOrEqual(0);
    expect(b2bLowIdx).toBeGreaterThan(b2bTopIdx);

    // Completed order auto-syncs PLATFORM_ORDER MarketPricePoint
    const ord = await prisma.order.create({
      data: {
        produceId: topProduce.id,
        buyerId: buyer.id,
        supplierId: topFarmer.id,
        agreedQuantity: 10,
        agreedPrice: 27,
        status: OrderStatus.DELIVERED,
      },
    });
    createdOrderIds.push(ord.id);
    await forecastingService.recordCompletedOrderPricePoint(ord.id);
    const syncedPt = await prisma.marketPricePoint.findFirst({
      where: { source: 'PLATFORM_ORDER', pricePaisePerKg: 2700 },
    });
    expect(syncedPt).toBeTruthy();
  });

  it('scopes Grounded Chat Assistant strictly to authenticated user, serves Recommendations & Analytics/Warehouse export & AI Evaluation gate', async () => {
    const suffix = crypto.randomBytes(3).toString('hex');
    const [u1, u2] = await Promise.all([
      prisma.user.create({
        data: {
          email: `p7-u1-${suffix}@test.com`,
          phone: `+919811${Date.now().toString().slice(-6)}`,
          name: 'Scoped Traveller',
          role: Role.TRAVELLER,
        },
      }),
      prisma.user.create({
        data: {
          email: `p7-u2-${suffix}@test.com`,
          name: 'Secret Supplier',
          role: Role.FARMER,
        },
      }),
    ]);
    createdUserIds.push(u1.id, u2.id);

    const p2 = await prisma.produce.create({
      data: {
        supplierId: u2.id,
        crop: 'SapotaSecretCrop',
        quantity: 12,
        harvestDate: new Date(),
        location: 'Private Farm',
        qualityGrade: 'Grade A',
        expectedPrice: 60,
      },
    });
    createdProduceIds.push(p2.id);

    const u1Order = await prisma.order.create({
      data: {
        produceId: p2.id,
        buyerId: u1.id,
        supplierId: u2.id,
        agreedQuantity: 5,
        agreedPrice: 60,
        status: OrderStatus.CONFIRMED,
      },
    });
    const otherOrder = await prisma.order.create({
      data: {
        produceId: p2.id,
        buyerId: adminId,
        supplierId: u2.id,
        agreedQuantity: 99,
        agreedPrice: 60,
        status: OrderStatus.DELIVERED,
      },
    });
    createdOrderIds.push(u1Order.id, otherOrder.id);

    // 1. Assistant answer is grounded in u1's own order and redacts PII
    const chatRes = await request(app)
      .post('/api/ai/assistant/chat')
      .set('Authorization', `Bearer ${signToken(u1.id)}`)
      .send({ message: 'What is the status of my order? Reach me at 9876543210 or u1@private.com' });
    expect(chatRes.status).toBe(200);
    const chatReply = chatRes.body.data.message.content as string;
    expect(chatReply).toContain(u1Order.id.slice(0, 8));
    expect(chatReply).not.toContain(otherOrder.id.slice(0, 8));
    expect(chatReply).not.toContain('9876543210');
    expect(chatReply).not.toContain('u1@private.com');

    const convRes = await request(app)
      .get('/api/ai/assistant/conversations')
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(convRes.status).toBe(200);
    expect(convRes.body.data.conversations.length).toBeGreaterThanOrEqual(1);

    // 2. Recommendations lifecycle (fetch -> click -> dismiss)
    const recoRes = await request(app)
      .get('/api/recommendations/mine')
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(recoRes.status).toBe(200);
    expect(recoRes.body.data.recommendations.length).toBeGreaterThanOrEqual(1);
    const firstRecoId = recoRes.body.data.recommendations[0].id as string;

    const clickRes = await request(app)
      .post(`/api/recommendations/${firstRecoId}/click`)
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(clickRes.status).toBe(200);

    const dismissRes = await request(app)
      .post(`/api/recommendations/${firstRecoId}/dismiss`)
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(dismissRes.status).toBe(200);

    const recoAfter = await request(app)
      .get('/api/recommendations/mine')
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(recoAfter.body.data.recommendations.some((r: any) => r.id === firstRecoId)).toBe(false);

    // 3. Analytics Overview, Funnels, Crops & PII-free Warehouse NDJSON/CSV export (ADMIN only)
    const nonAdminAn = await request(app)
      .get('/api/admin/analytics/overview')
      .set('Authorization', `Bearer ${signToken(u1.id)}`);
    expect(nonAdminAn.status).toBe(403);

    const [ovRes, fnRes, cropRes, whNdjsonRes, whCsvRes] = await Promise.all([
      request(app).get('/api/admin/analytics/overview?days=30').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/admin/analytics/funnels?days=30').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/admin/analytics/crops?days=30').set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .get('/api/admin/analytics/warehouse-export?table=events&format=ndjson')
        .set('Authorization', `Bearer ${adminToken}`),
      request(app)
        .get('/api/admin/analytics/warehouse-export?table=orders&format=csv')
        .set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(ovRes.status).toBe(200);
    expect(typeof ovRes.body.data.activeUsers.mau).toBe('number');
    expect(fnRes.status).toBe(200);
    expect(fnRes.body.data.supplyFunnel.length).toBe(5);
    expect(fnRes.body.data.demandFunnel.length).toBe(6);
    expect(cropRes.status).toBe(200);
    expect(whNdjsonRes.status).toBe(200);
    expect(whNdjsonRes.headers['content-type']).toContain('application/x-ndjson');
    expect(whNdjsonRes.text).not.toContain('@test.com');
    expect(whNdjsonRes.text).not.toContain('passwordHash');
    expect(whCsvRes.status).toBe(200);
    expect(whCsvRes.headers['content-type']).toContain('text/csv');

    // 4. AI Accuracy & Fallback Evaluation Endpoint
    const evalRes = await request(app)
      .post('/api/admin/ai/evaluate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(evalRes.status).toBe(201);
    expect(evalRes.body.data.allPassed).toBe(true);
    expect(evalRes.body.data.evaluations.length).toBe(5);
  });
});
