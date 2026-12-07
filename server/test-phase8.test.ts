import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MapsProviderType, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, resetRedisTestCounters } from './src/infra/redis';
import { invalidateMapsProviderCache } from './src/modules/trips/providers/directionsFactory';

describe('Phase 8: Multi-Corridor Scale, Maps Telemetry, Logistics Webhooks/GPS, B2B Standing Orders & Split Readiness', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdTripIds: string[] = [];
  const createdStandingOrderIds: string[] = [];
  const createdCorridorCodes: string[] = [];
  const createdWebhookEventIds: string[] = [];

  let adminId: string;
  let adminToken: string;

  const signToken = (id: string) =>
    jwt.sign({ userId: id }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '1h' });

  beforeAll(async () => {
    await resetRedisTestCounters('maps:');
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seeded admin user missing');
    adminId = admin.id;
    adminToken = signToken(admin.id);
  });

  afterAll(async () => {
    // Restore active maps provider flag back to MOCK cleanly
    await prisma.featureFlag
      .update({
        where: { key: 'active_maps_provider' },
        data: { metadata: { provider: MapsProviderType.MOCK } },
      })
      .catch(() => {});
    await invalidateMapsProviderCache();

    if (createdWebhookEventIds.length) {
      await prisma.logisticsWebhookEvent.deleteMany({
        where: { providerEventId: { in: createdWebhookEventIds } },
      });
    }
    if (createdOrderIds.length) {
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.farmerPayout.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.gstInvoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.logisticsShipment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdStandingOrderIds.length) {
      await prisma.b2bStandingOrder.deleteMany({ where: { id: { in: createdStandingOrderIds } } });
    }
    if (createdTripIds.length) {
      await prisma.trip.deleteMany({ where: { id: { in: createdTripIds } } });
    }
    if (createdProduceIds.length) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdCorridorCodes.length) {
      await prisma.pilotCorridor.deleteMany({ where: { code: { in: createdCorridorCodes } } });
    }
    if (createdUserIds.length) {
      await prisma.notificationLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.analyticsEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('maps:');

    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
  });

  it('1. serves public multi-corridor directory with ETag, launches new corridors (Admin only), filters produce, and aggregates ALL KPIs', async () => {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const corCode = `BLR_HUB_${suffix}`;
    createdCorridorCodes.push(corCode);

    const listRes = await request(app).get('/api/corridors');
    expect(listRes.status).toBe(200);
    expect(listRes.headers['cache-control']).toContain('public');
    expect(listRes.headers.etag).toBeTruthy();

    const cachedRes = await request(app)
      .get('/api/corridors')
      .set('If-None-Match', listRes.headers.etag);
    expect(cachedRes.status).toBe(304);

    const codes = listRes.body.data.corridors.map((c: any) => c.code);
    expect(codes).toContain('BLR_MYS_NH275');
    expect(codes).toContain('BLR_TMK_NH48');
    expect(codes).toContain('PUN_MUM_EXP');

    const traveller = await prisma.user.create({
      data: {
        email: `p8-cor-${suffix}@test.com`,
        name: 'Corridor Tester',
        role: Role.TRAVELLER,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    createdUserIds.push(traveller.id);
    const travToken = signToken(traveller.id);

    const forbiddenCreate = await request(app)
      .post('/api/admin/pilot/corridors')
      .set('Authorization', `Bearer ${travToken}`)
      .send({
        code: corCode,
        name: 'Unauthorized',
        cityOrigin: 'Bengaluru',
        cityDestination: 'Hubballi',
        state: 'Karnataka',
        centerLat: 15.36,
        centerLng: 75.12,
      });
    expect(forbiddenCreate.status).toBe(403);

    const createRes = await request(app)
      .post('/api/admin/pilot/corridors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: corCode,
        name: 'Bengaluru-Hubballi Expansion NH48',
        cityOrigin: 'Bengaluru',
        cityDestination: 'Hubballi',
        state: 'Karnataka',
        highwayCode: 'NH48',
        centerLat: 15.3647,
        centerLng: 75.124,
        corridorRadiusKm: 40,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.corridor.code).toBe(corCode);

    const dupRes = await request(app)
      .post('/api/admin/pilot/corridors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: corCode,
        name: 'Duplicate',
        cityOrigin: 'A',
        cityDestination: 'B',
        state: 'KA',
        centerLat: 15.36,
        centerLng: 75.12,
      });
    expect(dupRes.status).toBe(409);

    const allKpiRes = await request(app)
      .get('/api/admin/pilot/kpis?corridorCode=ALL')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allKpiRes.status).toBe(200);
    expect(allKpiRes.body.data.corridor.code).toBe('ALL');
    expect(allKpiRes.body.data.corridorsBreakdown.length).toBeGreaterThanOrEqual(4);

    const filteredProduceRes = await request(app)
      .get('/api/produce?corridorCode=BLR_TMK_NH48')
      .set('Authorization', `Bearer ${travToken}`);
    expect(filteredProduceRes.status).toBe(200);
    expect(
      filteredProduceRes.body.data.produce.some((p: any) => p.location.includes('Tumakuru'))
    ).toBe(true);
  });

  it('2. switches across MOCK, OSRM, OLA_MAPS, and MAPBOX with safe fallback and logs MapsUsageLog cache misses -> hits', async () => {
    const suffix = crypto.randomBytes(2).toString('hex');
    const traveller = await prisma.user.create({
      data: {
        email: `p8-maps-${suffix}@test.com`,
        name: 'Maps Cost Traveller',
        role: Role.TRAVELLER,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    createdUserIds.push(traveller.id);
    const travToken = signToken(traveller.id);

    for (const provider of ['OSRM', 'OLA_MAPS', 'MAPBOX'] as const) {
      const switchRes = await request(app)
        .patch('/api/admin/scale/maps-provider')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ provider });
      expect(switchRes.status).toBe(200);
      expect(switchRes.body.data.provider).toBe(provider);

      const trip1 = await request(app)
        .post('/api/trips')
        .set('Authorization', `Bearer ${travToken}`)
        .send({
          originName: 'Bengaluru',
          originLat: 12.9716,
          originLng: 77.5946,
          destinationName: 'Tumakuru',
          destinationLat: 13.3379,
          destinationLng: 77.1173,
          departureTime: new Date(Date.now() + 7200_000).toISOString(),
          corridorRadiusKm: 25,
        });
      expect(trip1.status).toBe(201);
      createdTripIds.push(trip1.body.data.trip.id);
      expect(trip1.body.data.trip.routeProvider).toBe(provider.toLowerCase());
      expect(trip1.body.data.trip.isSimulation).toBe(true);
    }

    // Repeated same route under MAPBOX hits Redis cache with 0 additional cost
    const tripCached = await request(app)
      .post('/api/trips')
      .set('Authorization', `Bearer ${travToken}`)
      .send({
        originName: 'Bengaluru',
        originLat: 12.9716,
        originLng: 77.5946,
        destinationName: 'Tumakuru',
        destinationLat: 13.3379,
        destinationLng: 77.1173,
        departureTime: new Date(Date.now() + 10800_000).toISOString(),
        corridorRadiusKm: 25,
      });
    expect(tripCached.status).toBe(201);
    createdTripIds.push(tripCached.body.data.trip.id);
    expect(tripCached.body.data.trip.routeCacheHit).toBe(true);

    const telemRes = await request(app)
      .get('/api/admin/scale/maps-telemetry')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(telemRes.status).toBe(200);
    expect(telemRes.body.data.summary.totalRequests).toBeGreaterThanOrEqual(4);
    expect(telemRes.body.data.summary.cacheHits).toBeGreaterThanOrEqual(1);
    expect(telemRes.body.data.summary.projectedSavingsPaise).toBeGreaterThan(0);

    // Switch back to MOCK cleanly
    await request(app)
      .patch('/api/admin/scale/maps-provider')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ provider: 'MOCK' });
  });

  it('3. dispatches B2B logistics shipment, validates GPS, enforces raw-body HMAC-SHA256 webhooks & deduplicates replays', async () => {
    const suffix = crypto.randomBytes(2).toString('hex');
    const [farmer, buyer, stranger] = await Promise.all([
      prisma.user.create({
        data: {
          email: `p8-ship-f-${suffix}@test.com`,
          name: 'Logistics Farmer',
          role: Role.FARMER,
          location: 'Mandya',
          verificationStatus: VerificationStatus.VERIFIED,
        },
      }),
      prisma.user.create({
        data: {
          email: `p8-ship-b-${suffix}@test.com`,
          name: 'Logistics Buyer',
          role: Role.BUYER,
          location: 'Bengaluru',
        },
      }),
      prisma.user.create({
        data: {
          email: `p8-ship-s-${suffix}@test.com`,
          name: 'Unrelated Buyer',
          role: Role.BUYER,
          location: 'Mysuru',
        },
      }),
    ]);
    createdUserIds.push(farmer.id, buyer.id, stranger.id);

    const produce = await prisma.produce.create({
      data: {
        supplierId: farmer.id,
        crop: 'Tomato',
        quantity: 100,
        qualityGrade: 'Grade A',
        expectedPrice: 30,
        location: 'Mandya NH275',
        latitude: 12.5218,
        longitude: 76.8951,
        harvestDate: new Date(),
      },
    });
    createdProduceIds.push(produce.id);

    const fToken = signToken(farmer.id);
    const bToken = signToken(buyer.id);
    const sToken = signToken(stranger.id);

    const ordRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ produceId: produce.id, quantity: 20 });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.data.order.id;
    createdOrderIds.push(orderId);

    await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${fToken}`)
      .send({ status: 'CONFIRMED' });

    const dispRes = await request(app)
      .post(`/api/orders/${orderId}/shipment`)
      .set('Authorization', `Bearer ${fToken}`)
      .send({ provider: 'PORTER' });
    expect(dispRes.status).toBe(201);
    const trackingId = dispRes.body.data.shipment.externalTrackingId;
    expect(dispRes.body.data.shipment.provider).toBe('PORTER');

    // Stranger cannot view order shipment (403)
    const strangerGet = await request(app)
      .get(`/api/orders/${orderId}/shipment`)
      .set('Authorization', `Bearer ${sToken}`);
    expect(strangerGet.status).toBe(403);

    // Invalid GPS coordinate rejected with 400
    const badPing = await request(app)
      .post(`/api/orders/${orderId}/shipment/ping`)
      .set('Authorization', `Bearer ${fToken}`)
      .send({ latitude: 105, longitude: 210 });
    expect(badPing.status).toBe(400);

    // Valid GPS ping stored cleanly
    const goodPing = await request(app)
      .post(`/api/orders/${orderId}/shipment/ping`)
      .set('Authorization', `Bearer ${fToken}`)
      .send({ latitude: 12.7409, longitude: 77.2797, speedKmh: 50, etaMinutes: 35, status: 'IN_TRANSIT' });
    expect(goodPing.status).toBe(201);

    const secret =
      ENV.LOGISTICS_WEBHOOK_SECRET ||
      process.env.LOGISTICS_WEBHOOK_SECRET ||
      'dev-logistics-webhook-secret-local';

    // Bad HMAC signature -> 401 + AuditLog SHIPMENT_WEBHOOK_INVALID
    const badHook = await request(app)
      .post('/api/webhooks/logistics/porter')
      .set('Content-Type', 'application/json')
      .set('X-Logistics-Signature', 'deadbeef'.repeat(8))
      .send(JSON.stringify({ eventId: `evt-bad-${suffix}`, eventType: 'shipment.DELIVERED', externalTrackingId: trackingId, status: 'DELIVERED' }));
    expect(badHook.status).toBe(401);

    const invalidAudit = await prisma.auditLog.findFirst({
      where: { action: 'SHIPMENT_WEBHOOK_INVALID' },
      orderBy: { createdAt: 'desc' },
    });
    expect(invalidAudit).toBeTruthy();

    // Valid signed DELIVERED webhook advances order + stores GPS ping + deduplicates replay
    const evtId = `evt-deliv-${suffix}`;
    createdWebhookEventIds.push(evtId);
    const payloadStr = JSON.stringify({
      eventId: evtId,
      eventType: 'shipment.DELIVERED',
      externalTrackingId: trackingId,
      status: 'DELIVERED',
      latitude: 12.9716,
      longitude: 77.5946,
    });
    const validSig = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');

    const okHook = await request(app)
      .post('/api/webhooks/logistics/porter')
      .set('Content-Type', 'application/json')
      .set('X-Logistics-Signature', validSig)
      .send(payloadStr);
    expect(okHook.status).toBe(200);
    expect(okHook.body.data.duplicate).toBe(false);
    expect(okHook.body.data.orderStatus).toBe('DELIVERED');

    const replayHook = await request(app)
      .post('/api/webhooks/logistics/porter')
      .set('Content-Type', 'application/json')
      .set('X-Logistics-Signature', validSig)
      .send(payloadStr);
    expect(replayHook.status).toBe(200);
    expect(replayHook.body.data.duplicate).toBe(true);

    const buyerGet = await request(app)
      .get(`/api/orders/${orderId}/shipment`)
      .set('Authorization', `Bearer ${bToken}`);
    expect(buyerGet.status).toBe(200);
    expect(buyerGet.body.data.shipment.status).toBe('DELIVERED');
    expect(buyerGet.body.data.shipment.pings.length).toBeGreaterThanOrEqual(3);
  });

  it('4. executes B2B standing orders with integer-paise bulk discount tiers, prevents Traveller oversell on shared stock, and preserves Reconciliation discrepancy=0', async () => {
    const suffix = crypto.randomBytes(2).toString('hex');
    const [farmer, buyer, traveller] = await Promise.all([
      prisma.user.create({
        data: {
          email: `p8-b2b-f-${suffix}@test.com`,
          name: 'Bulk Tier Farmer',
          role: Role.FARMER,
          location: 'Tumakuru',
          verificationStatus: VerificationStatus.VERIFIED,
        },
      }),
      prisma.user.create({
        data: {
          email: `p8-b2b-b-${suffix}@test.com`,
          name: 'Bulk Buyer',
          role: Role.BUYER,
          location: 'Bengaluru',
        },
      }),
      prisma.user.create({
        data: {
          email: `p8-b2b-t-${suffix}@test.com`,
          name: 'Shared Pool Traveller',
          role: Role.TRAVELLER,
          location: 'Bengaluru',
        },
      }),
    ]);
    createdUserIds.push(farmer.id, buyer.id, traveller.id);

    const produce = await prisma.produce.create({
      data: {
        supplierId: farmer.id,
        crop: 'Potato',
        quantity: 150,
        qualityGrade: 'Grade A',
        expectedPrice: 30,
        bulkDiscountTiers: [
          { minQty: 50, discountBps: 500 },
          { minQty: 120, discountBps: 1000 },
        ],
        location: 'Tumakuru NH48',
        harvestDate: new Date(),
      },
    });
    createdProduceIds.push(produce.id);

    const bToken = signToken(buyer.id);
    const tToken = signToken(traveller.id);

    const standingRes = await request(app)
      .post('/api/b2b/standing-orders')
      .set('Authorization', `Bearer ${bToken}`)
      .send({
        produceId: produce.id,
        crop: 'Potato',
        qualityGrade: 'Grade A',
        quantityPerCycle: 100,
        maxPricePaisePerKg: 3200,
        cadence: 'WEEKLY',
        deliveryLocation: 'Bengaluru Yeshwantpur APMC',
        corridorCode: 'BLR_TMK_NH48',
      });
    expect(standingRes.status).toBe(201);
    const standingId = standingRes.body.data.standingOrder.id;
    createdStandingOrderIds.push(standingId);

    const execRes = await request(app)
      .post(`/api/b2b/standing-orders/${standingId}/execute`)
      .set('Authorization', `Bearer ${bToken}`);
    expect(execRes.status).toBe(201);
    const createdOrder = execRes.body.data.order;
    createdOrderIds.push(createdOrder.id);

    // 100 kg qualifies for 500 bps (5% off Rs 30.00 -> Rs 28.50/kg, exact 285000 paise)
    expect(createdOrder.agreedPrice).toBe(28.5);
    expect(execRes.body.data.pricing.discountBps).toBe(500);
    expect(execRes.body.data.pricing.grossAmountPaise).toBe(285000);

    // Shared inventory pool dropped from 150 -> 50 kg: Traveller requesting 60 kg MUST fail 409
    const oversellAttempt = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${tToken}`)
      .send({ produceId: produce.id, quantity: 60 });
    expect(oversellAttempt.status).toBe(409);

    // Buyer pays & simulates capture on the bulk-discounted order
    const payCreate = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${bToken}`)
      .send({ orderId: createdOrder.id, idempotencyKey: `p8-pay-${suffix}` });
    expect(payCreate.status).toBe(201);
    expect(payCreate.body.data.payment.amount).toBe(285000);

    const simRes = await request(app)
      .post(`/api/payments/${payCreate.body.data.payment.id}/simulate`)
      .set('Authorization', `Bearer ${bToken}`)
      .send({ success: true });
    expect(simRes.status).toBe(200);

    // Confirm paise-exact reconciliation remains MATCHED (discrepancyPaise === 0)
    const reconRes = await request(app)
      .post('/api/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.report.status).toBe('MATCHED');
    expect(reconRes.body.data.report.discrepancyPaise).toBe(0);
  });

  it('5. exposes Admin read-replica routing status, BullMQ queue depths, module p95 split advisor, and blocks non-admins (403)', async () => {
    const suffix = crypto.randomBytes(2).toString('hex');
    const buyer = await prisma.user.create({
      data: {
        email: `p8-scale-b-${suffix}@test.com`,
        name: 'Scale Non-Admin',
        role: Role.BUYER,
      },
    });
    createdUserIds.push(buyer.id);

    const denied = await request(app)
      .get('/api/admin/scale/readiness')
      .set('Authorization', `Bearer ${signToken(buyer.id)}`);
    expect(denied.status).toBe(403);

    const readinessRes = await request(app)
      .get('/api/admin/scale/readiness?audit=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(readinessRes.status).toBe(200);
    expect(readinessRes.body.data.architectureMode).toBe('MODULAR_MONOLITH_READY');
    expect(['primary_only', 'primary_plus_read_replica']).toContain(readinessRes.body.data.database.mode);
    expect(readinessRes.body.data.queues.some((q: any) => q.name === 'standing-orders')).toBe(true);
    expect(readinessRes.body.data.splitAdvisor.length).toBeGreaterThanOrEqual(8);
    expect(readinessRes.body.data.finops.monthlyBudgetUsd).toBeGreaterThan(0);

    const finopsAudit = await prisma.auditLog.findFirst({
      where: { action: 'FINOPS_BUDGET_CHECKED', actorId: adminId },
      orderBy: { createdAt: 'desc' },
    });
    expect(finopsAudit).toBeTruthy();
  });
});
