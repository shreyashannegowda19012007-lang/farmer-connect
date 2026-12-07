import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { AuditAction, PaymentStatus, Role } from '@prisma/client';
import app from './src/index';
import { prisma } from './src/infra/prisma';
import { resetRedisTestCounters, closeRedis } from './src/infra/redis';
import { closeQueues } from './src/infra/queues';
import { getLastTestOtp } from './src/modules/auth/providers/otpProvider';

describe('Phase 1: PostgreSQL, PostGIS, Redis, OTP, Refresh Rotation, AuditLog & BullMQ', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPhones: string[] = [];

  let farmerToken: string;
  let buyerToken: string;
  let adminToken: string;
  let farmerId: string;
  let buyerId: string;

  beforeAll(async () => {
    await resetRedisTestCounters('otp:');
    const secret = process.env.JWT_SECRET!;

    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seed admin missing');
    adminToken = jwt.sign({ userId: admin.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const ts = Date.now();
    const farmer = await prisma.user.create({
      data: {
        email: `p1-farmer-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase1 Farmer',
        role: Role.FARMER,
        location: 'Mysuru',
      },
    });
    farmerId = farmer.id;
    createdUserIds.push(farmerId);
    farmerToken = jwt.sign({ userId: farmer.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const buyer = await prisma.user.create({
      data: {
        email: `p1-buyer-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase1 Buyer',
        role: Role.BUYER,
        location: 'Bengaluru',
      },
    });
    buyerId = buyer.id;
    createdUserIds.push(buyerId);
    buyerToken = jwt.sign({ userId: buyer.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });
  });

  afterAll(async () => {
    await closeQueues();

    if (createdOrderIds.length > 0) {
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdProduceIds.length > 0) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdPhones.length > 0) {
      await prisma.otpCode.deleteMany({ where: { phone: { in: createdPhones } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('otp:');
    await closeRedis();
  });

  describe('PostgreSQL Native Constraints & Partial Unique Indexes', () => {
    it('enforces CHECK constraints and idx_payment_one_active_per_order partial unique index', async () => {
      await expect(
        prisma.$executeRaw`
          INSERT INTO "Produce" ("id", "supplierId", "crop", "quantity", "harvestDate", "location", "qualityGrade", "expectedPrice", "status", "updatedAt")
          VALUES (gen_random_uuid()::text, ${farmerId}, 'BadCrop', 10, NOW(), 'Mysuru', 'Grade A', -5, 'AVAILABLE'::"ProduceStatus", NOW())
        `
      ).rejects.toThrow();

      const prod = await prisma.produce.create({
        data: {
          supplierId: farmerId,
          crop: 'Guava',
          quantity: 100,
          harvestDate: new Date(),
          location: 'Mysuru',
          qualityGrade: 'Grade A',
          expectedPrice: 40,
        },
      });
      createdProduceIds.push(prod.id);

      const order = await prisma.order.create({
        data: {
          produceId: prod.id,
          buyerId,
          supplierId: farmerId,
          agreedQuantity: 10,
          agreedPrice: 40,
        },
      });
      createdOrderIds.push(order.id);

      await prisma.payment.create({
        data: {
          orderId: order.id,
          buyerId,
          amount: 40000,
          status: PaymentStatus.PENDING,
          idempotencyKey: `p1-first-${Date.now()}`,
        },
      });

      // Second active PENDING payment on same order must fail at PostgreSQL index level
      await expect(
        prisma.payment.create({
          data: {
            orderId: order.id,
            buyerId,
            amount: 40000,
            status: PaymentStatus.PENDING,
            idempotencyKey: `p1-second-${Date.now()}`,
          },
        })
      ).rejects.toThrow();
    });
  });

  describe('PostGIS Spatial Queries (Nearby & Corridor)', () => {
    let mysuruProdId: string;
    let hubballiProdId: string;

    beforeAll(async () => {
      const mRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({
          crop: 'Mango',
          quantity: 120,
          harvestDate: '2027-05-01',
          location: 'Mysuru Farm',
          qualityGrade: 'Grade A',
          expectedPrice: 65,
          latitude: 12.2958,
          longitude: 76.6394,
        });
      expect(mRes.status).toBe(201);
      mysuruProdId = mRes.body.data.produce.id;
      createdProduceIds.push(mysuruProdId);

      const hRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({
          crop: 'Mango',
          quantity: 180,
          harvestDate: '2027-05-01',
          location: 'Hubballi Farm',
          qualityGrade: 'Grade A',
          expectedPrice: 55,
          latitude: 15.3647,
          longitude: 75.124,
        });
      expect(hRes.status).toBe(201);
      hubballiProdId = hRes.body.data.produce.id;
      createdProduceIds.push(hubballiProdId);
    });

    it('finds distance-sorted produce within PostGIS ST_DWithin radius and rejects bad coords', async () => {
      const nearbyRes = await request(app)
        .get('/api/produce/nearby?lat=12.9716&lng=77.5946&radiusKm=150&crop=mango&grade=A')
        .set('Authorization', `Bearer ${buyerToken}`);

      expect(nearbyRes.status).toBe(200);
      const list = nearbyRes.body.data.produce as Array<{ id: string; distanceKm: number }>;
      expect(list.some(p => p.id === mysuruProdId)).toBe(true);
      expect(list.some(p => p.id === hubballiProdId)).toBe(false);
      const mysuruItem = list.find(p => p.id === mysuruProdId)!;
      expect(mysuruItem.distanceKm).toBeGreaterThan(100);
      expect(mysuruItem.distanceKm).toBeLessThan(150);

      const corridorRes = await request(app)
        .get('/api/geo/corridor?startLat=12.9716&startLng=77.5946&endLat=12.2958&endLng=76.6394&bufferKm=25&crop=mango')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(corridorRes.status).toBe(200);
      expect(corridorRes.body.data.produce.some((p: any) => p.id === mysuruProdId)).toBe(true);

      const badCoordRes = await request(app)
        .get('/api/produce/nearby?lat=999&lng=77.5')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(badCoordRes.status).toBe(400);
    });
  });

  describe('Phone OTP Auth, Rate Limits, Attempt Lockout & Refresh Token Rotation', () => {
    it('enforces cooldown, locks after 5 wrong OTP attempts, verifies valid OTP, and detects refresh reuse', async () => {
      const phone = `+9198${String(Date.now()).slice(-8)}`;
      createdPhones.push(phone);

      // 1. Request OTP -> 200
      const req1 = await request(app).post('/api/auth/otp/request').send({ phone, purpose: 'LOGIN' });
      expect(req1.status).toBe(200);

      // Immediate repeat -> 429 cooldown
      const reqCooldown = await request(app).post('/api/auth/otp/request').send({ phone, purpose: 'LOGIN' });
      expect(reqCooldown.status).toBe(429);

      // Wrong code 4 times -> 400, 5th attempt -> 429 locked
      for (let i = 0; i < 4; i++) {
        const bad = await request(app).post('/api/auth/otp/verify').send({ phone, code: '000000' });
        expect(bad.status).toBe(400);
      }
      const fifth = await request(app).post('/api/auth/otp/verify').send({ phone, code: '000000' });
      expect(fifth.status).toBe(429);

      // 2. Request a new OTP cleanly after resetting cooldown key
      await resetRedisTestCounters('otp:');
      const req2 = await request(app).post('/api/auth/otp/request').send({ phone, purpose: 'LOGIN' });
      expect(req2.status).toBe(200);
      const otpCode = getLastTestOtp(phone);
      expect(otpCode).toMatch(/^\d{6}$/);

      // Reject ADMIN role on OTP verify
      const adminOtp = await request(app)
        .post('/api/auth/otp/verify')
        .send({ phone, code: otpCode, role: 'ADMIN' });
      expect(adminOtp.status).toBe(400);

      // Verify valid OTP -> creates user with phoneVerified=true and returns tokens
      const verifyOk = await request(app)
        .post('/api/auth/otp/verify')
        .send({ phone, code: otpCode, name: 'OTP Farmer', role: 'FARMER' });
      expect(verifyOk.status).toBe(200);
      expect(verifyOk.body.data.token).toBeTruthy();
      expect(verifyOk.body.data.refreshToken).toBeTruthy();
      expect(verifyOk.body.data.user.phoneVerified).toBe(true);
      const otpUserId = verifyOk.body.data.user.id;
      createdUserIds.push(otpUserId);

      const rt1 = verifyOk.body.data.refreshToken as string;

      // 3. Rotate refresh token: rt1 -> rt2
      const ref1 = await request(app).post('/api/auth/refresh').send({ refreshToken: rt1 });
      expect(ref1.status).toBe(200);
      const rt2 = ref1.body.data.refreshToken as string;
      expect(rt2).toBeTruthy();
      expect(rt2).not.toBe(rt1);

      // 4. Reuse detection: replaying revoked rt1 revokes entire family including rt2
      const replayRt1 = await request(app).post('/api/auth/refresh').send({ refreshToken: rt1 });
      expect(replayRt1.status).toBe(401);

      const tryRt2AfterReuse = await request(app).post('/api/auth/refresh').send({ refreshToken: rt2 });
      expect(tryRt2AfterReuse.status).toBe(401);

      // Verify hourly rate limit (5 requests/hr -> 6th returns 429)
      const phoneQuota = `+9197${String(Date.now()).slice(-8)}`;
      createdPhones.push(phoneQuota);
      for (let i = 0; i < 5; i++) {
        await resetRedisTestCounters('otp:cooldown:');
        const okReq = await request(app).post('/api/auth/otp/request').send({ phone: phoneQuota });
        expect(okReq.status).toBe(200);
      }
      await resetRedisTestCounters('otp:cooldown:');
      const sixthReq = await request(app).post('/api/auth/otp/request').send({ phone: phoneQuota });
      expect(sixthReq.status).toBe(429);
    });
  });

  describe('Audit Logs, Readiness Health, OpenAPI & BullMQ Reconciliation', () => {
    it('restricts audit-logs and reconciliation to ADMIN, runs BullMQ reconciliation job, and verifies health/openapi', async () => {
      const readyRes = await request(app).get('/api/health/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.status).toBe('ready');
      expect(readyRes.body.checks.postgres.ok).toBe(true);
      expect(readyRes.body.checks.postgis.ok).toBe(true);
      expect(readyRes.body.checks.redis.ok).toBe(true);

      const specRes = await request(app).get('/api/openapi.json');
      expect(specRes.status).toBe(200);
      expect(specRes.body.openapi).toBe('3.1.0');

      const buyerAuditRes = await request(app)
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(buyerAuditRes.status).toBe(403);

      const adminAuditRes = await request(app)
        .get(`/api/admin/audit-logs?action=${AuditAction.OTP_VERIFIED}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminAuditRes.status).toBe(200);
      expect(adminAuditRes.body.data.logs.length).toBeGreaterThanOrEqual(1);

      const buyerReconRes = await request(app)
        .post('/api/admin/reconciliation/run')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(buyerReconRes.status).toBe(403);

      const adminReconRes = await request(app)
        .post('/api/admin/reconciliation/run')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminReconRes.status).toBe(200);
      expect(adminReconRes.body.data.jobId).toBeTruthy();
      expect(adminReconRes.body.data.report.balanced).toBe(true);
    });
  });
});
