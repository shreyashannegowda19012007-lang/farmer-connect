import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from './src/index';
import { prisma } from './src/prismaClient';
import jwt from 'jsonwebtoken';

describe('HTTP API Security & Integration Tests', () => {
  let buyerToken: string;
  let otherBuyerToken: string;
  let farmerToken: string;
  let adminToken: string;
  let buyerId: string;
  let otherBuyerId: string;
  let farmerId: string;
  let orderId: string;
  let deliveredOrderId: string;
  let produceId: string;
  let paymentId: string;

  beforeAll(async () => {
    const buyer = await prisma.user.findFirst({ where: { email: 'buyer@demo.com' } });
    const farmer = await prisma.user.findFirst({ where: { email: 'farmer@demo.com' } });
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });

    if (!buyer || !farmer || !admin) throw new Error('Missing seed users');
    buyerId = buyer.id;
    farmerId = farmer.id;

    const otherBuyer = await prisma.user.create({
      data: {
        email: `other-buyer-${Date.now()}@test.com`,
        passwordHash: 'hash',
        name: 'Other Buyer',
        role: 'BUYER'
      }
    });
    otherBuyerId = otherBuyer.id;

    const secret = process.env.JWT_SECRET!;
    buyerToken = jwt.sign({ userId: buyer.id, role: buyer.role }, secret, { expiresIn: '1h' });
    otherBuyerToken = jwt.sign({ userId: otherBuyer.id, role: otherBuyer.role }, secret, { expiresIn: '1h' });
    farmerToken = jwt.sign({ userId: farmer.id, role: farmer.role }, secret, { expiresIn: '1h' });
    adminToken = jwt.sign({ userId: admin.id, role: admin.role }, secret, { expiresIn: '1h' });

    const produce = await prisma.produce.findFirst({ where: { supplierId: farmer.id } });
    if (!produce) throw new Error('Missing produce');
    produceId = produce.id;

    const order = await prisma.order.create({
      data: { buyerId: buyer.id, supplierId: farmer.id, produceId: produce.id, agreedPrice: 50, agreedQuantity: 10, status: 'PENDING' }
    });
    orderId = order.id;
  });

  afterAll(async () => {
    const createdOrderIds = [orderId, deliveredOrderId].filter(Boolean);
    if (createdOrderIds.length > 0) {
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (otherBuyerId) {
      await prisma.user.deleteMany({ where: { id: otherBuyerId } });
    }
  });

  describe('Authentication Middleware', () => {
    it('should reject missing token (401)', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('should reject invalid token (401)', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer INVALID_TOKEN_123');
      expect(res.status).toBe(401);
    });

    it('should reject expired token (401)', async () => {
      const secret = process.env.JWT_SECRET!;
      const expiredToken = jwt.sign({ userId: buyerId, role: 'BUYER' }, secret, { expiresIn: '-1h' });
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(res.status).toBe(401);
    });

    it('should accept valid token (200)', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(buyerId);
    });
  });

  describe('Authorization & Access Control', () => {
    it('buyer accessing another buyer order (403)', async () => {
      const res = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${otherBuyerToken}`);
      expect(res.status).toBe(403);
    });

    it('unauthorized escrow lock attempt by FARMER (403)', async () => {
      const res = await request(app)
        .post('/api/escrow/lock')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ paymentId: '123e4567-e89b-42d3-a456-426614174000', idempotencyKey: 'key' });
      expect(res.status).toBe(403);
    });

    it('unauthorized escrow ledger read by another buyer (403)', async () => {
      const res = await request(app)
        .get(`/api/orders/${orderId}/escrow`)
        .set('Authorization', `Bearer ${otherBuyerToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('Validation & Edge Cases', () => {
    it('missing required fields returns 400', async () => {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ quantity: 10 }); // Missing produceId
      expect(res.status).toBe(400);
    });

    it('invalid UUID format returns 400', async () => {
      const res = await request(app)
        .get('/api/orders/not-a-uuid')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(res.status).toBe(400);
    });

    it('overselling produce returns 409 Insufficient inventory', async () => {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId, quantity: 10000 }); // Available is 500
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/insufficient inventory/i);
    });

    it('malformed JSON returns 400 JSON error', async () => {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .set('Content-Type', 'application/json')
        .send('{"broken":');
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('unknown route returns 404 JSON error', async () => {
      const res = await request(app).get('/api/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Payment & Escrow (HTTP Wrapping)', () => {
    const testRunId = Date.now().toString();

    it('create payment (201)', async () => {
      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ orderId, idempotencyKey: `http-pmt-1-${testRunId}` });
      expect(res.status).toBe(201);
      expect(res.body.data.payment.status).toBe('PENDING');
      paymentId = res.body.data.payment.id;
    });

    it('duplicate idempotency key (200/201)', async () => {
      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ orderId, idempotencyKey: `http-pmt-1-${testRunId}` });
      expect([200, 201]).toContain(res.status);
      expect(res.body.data.payment.id).toBe(paymentId);
    });

    it('simulate payment webhook success', async () => {
      const res = await request(app)
        .post(`/api/payments/${paymentId}/simulate`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ success: true });
      expect(res.status).toBe(200);
      expect(res.body.data.payment.status).toBe('CAPTURED');
    });

    it('escrow lock successfully created (201)', async () => {
      const res = await request(app)
        .post('/api/escrow/lock')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ paymentId, idempotencyKey: `http-esc-1-${testRunId}` });
      expect(res.status).toBe(201);
      expect(res.body.data.escrowEntry.entryType).toBe('ESCROW_LOCKED');
    });

    it('cancelled order payment attempt (400)', async () => {
      const cancelRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ status: 'CANCELLED' });
      expect(cancelRes.status).toBe(200);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ orderId, idempotencyKey: `http-pmt-2-${testRunId}` });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/cancelled/i);
    });
  });

  describe('Escrow Release & Lifecycle (HTTP)', () => {
    let deliveredPaymentId: string;
    const testReleaseId = Date.now().toString();

    beforeAll(async () => {
      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId, quantity: 5 });
      expect(orderRes.status).toBe(201);
      deliveredOrderId = orderRes.body.data.order.id;

      const pmtRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ orderId: deliveredOrderId, idempotencyKey: `pmt-rel-${testReleaseId}` });
      deliveredPaymentId = pmtRes.body.data.payment.id;

      await request(app)
        .post(`/api/payments/${deliveredPaymentId}/simulate`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ success: true });

      await request(app)
        .post('/api/escrow/lock')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ paymentId: deliveredPaymentId, idempotencyKey: `esc-rel-${testReleaseId}` });
    });

    it('rejects escrow release attempt by BUYER (403)', async () => {
      const res = await request(app)
        .post('/api/escrow/release')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ paymentId: deliveredPaymentId, idempotencyKey: `rel-buyer-${testReleaseId}` });
      expect(res.status).toBe(403);
    });

    it('rejects escrow release if order is not DELIVERED (400)', async () => {
      const res = await request(app)
        .post('/api/escrow/release')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentId: deliveredPaymentId, idempotencyKey: `rel-not-deliv-${testReleaseId}` });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/DELIVERED/i);
    });

    it('admin releases escrow after full HTTP fulfillment lifecycle (201)', async () => {
      for (const nextStatus of ['CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT']) {
        const stepRes = await request(app)
          .patch(`/api/orders/${deliveredOrderId}/status`)
          .set('Authorization', `Bearer ${farmerToken}`)
          .send({ status: nextStatus });
        expect(stepRes.status).toBe(200);
      }

      const deliverRes = await request(app)
        .patch(`/api/orders/${deliveredOrderId}/status`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ status: 'DELIVERED' });
      expect(deliverRes.status).toBe(200);

      const res = await request(app)
        .post('/api/escrow/release')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentId: deliveredPaymentId, idempotencyKey: `rel-admin-${testReleaseId}` });
      expect(res.status).toBe(201);
      expect(res.body.data.escrowEntry.entryType).toBe('ESCROW_RELEASED');
    });

    it('duplicate release is idempotent (201)', async () => {
      const res = await request(app)
        .post('/api/escrow/release')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentId: deliveredPaymentId, idempotencyKey: `rel-admin-${testReleaseId}` });
      expect(res.status).toBe(201);
      expect(res.body.data.escrowEntry.entryType).toBe('ESCROW_RELEASED');
    });
  });

  describe('Auditing & Ledger Visibility', () => {
    it('admin can list all escrow entries (200)', async () => {
      const res = await request(app)
        .get('/api/escrow')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data.escrowEntries)).toBe(true);
      expect(res.body.data.escrowEntries.length).toBeGreaterThan(0);
    });

    it('admin can list all payments (200)', async () => {
      const res = await request(app)
        .get('/api/payments')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data.payments)).toBe(true);
      expect(res.body.data.payments.length).toBeGreaterThan(0);
    });
  });

  describe('Multi-Role Matches', () => {
    it('farmer can fetch matching buyer requirements (200)', async () => {
      const res = await request(app)
        .get('/api/matches')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.matches)).toBe(true);
    });
  });

  describe('Referential Integrity & Delete Guards', () => {
    it('blocks deletion of produce when orders reference it (400)', async () => {
      const res = await request(app)
        .delete(`/api/produce/${produceId}`)
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/existing orders/i);
    });

    it('handles duplicate user registration email (400)', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'farmer@demo.com',
          password: 'password123',
          name: 'Duplicate Farmer',
          role: 'FARMER'
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/already in use/i);
    });
  });
});
