import crypto from 'crypto';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { FulfillmentMode, OrderStatus, PaymentStatus, ProduceStatus, Role, VerificationStatus } from '@prisma/client';
import { createApp } from './src/app';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { getModuleLatencyStats } from './src/infra/middleware/latencyTracker';

const app = createApp();

describe('Deep Production Audit Regressions', () => {
  const createdUserIds: string[] = [];
  let buyerId = '';
  let farmerId = '';
  let produceId = '';
  let orderId = '';
  let paymentId = '';
  let buyerToken = '';
  let farmerToken = '';
  let providerOrderId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const [buyer, farmer] = await Promise.all([
      prisma.user.create({
        data: {
          email: `audit-buyer-${suffix}@test.com`,
          passwordHash: 'hash',
          name: 'Audit Buyer',
          role: Role.BUYER,
          location: 'Bengaluru',
        },
      }),
      prisma.user.create({
        data: {
          email: `audit-farmer-${suffix}@test.com`,
          passwordHash: 'hash',
          name: 'Audit Farmer',
          role: Role.FARMER,
          location: 'Mandya',
          verificationStatus: VerificationStatus.VERIFIED,
        },
      }),
    ]);
    buyerId = buyer.id;
    farmerId = farmer.id;
    createdUserIds.push(buyerId, farmerId);

    const jwt = await import('jsonwebtoken');
    buyerToken = jwt.default.sign({ userId: buyerId }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '15m' });
    farmerToken = jwt.default.sign({ userId: farmerId }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '15m' });

    const produce = await prisma.produce.create({
      data: {
        supplierId: farmerId,
        crop: 'Tomato',
        quantity: 20,
        unit: 'KG',
        harvestDate: new Date(),
        location: 'Mandya',
        qualityGrade: 'Grade A',
        expectedPrice: 40,
        status: ProduceStatus.AVAILABLE,
      },
    });
    produceId = produce.id;

    const order = await prisma.order.create({
      data: {
        produceId,
        buyerId,
        supplierId: farmerId,
        fulfillmentMode: FulfillmentMode.B2B_DELIVERY,
        agreedQuantity: 5,
        agreedPrice: 40,
        status: OrderStatus.CANCELLED,
      },
    });
    orderId = order.id;

    providerOrderId = `order_audit_${suffix.slice(0, 12)}`;
    const payment = await prisma.payment.create({
      data: {
        orderId,
        buyerId,
        amount: 20000,
        currency: 'INR',
        status: PaymentStatus.REFUNDED,
        refundedAmountPaise: 20000,
        provider: 'mock',
        providerOrderId,
        idempotencyKey: `pmt_audit_${suffix}`,
      },
    });
    paymentId = payment.id;
  });

  afterAll(async () => {
    if (orderId) {
      await prisma.escrowLedger.deleteMany({ where: { orderId } });
      await prisma.refund.deleteMany({ where: { orderId } });
      await prisma.payment.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
    }
    if (produceId) {
      await prisma.produce.deleteMany({ where: { id: produceId } });
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('bounds latencyTracker domains for arbitrary 404 paths to prevent memory DoS', async () => {
    await request(app).get('/api/random-scanner-probe-abc-123');
    await request(app).get('/api/another-unknown-endpoint-xyz');
    const stats = getModuleLatencyStats();
    const modules = stats.map(s => s.module);
    expect(modules).not.toContain('random-scanner-probe-abc-123');
    expect(modules).not.toContain('another-unknown-endpoint-xyz');
    expect(modules).toContain('other');
  });

  it('ignores late payment.captured webhook on cancelled/refunded order without resurrecting state', async () => {
    const evtId = `evt_late_${Date.now()}`;
    const payload = JSON.stringify({
      id: evtId,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_late_${Date.now()}`,
            order_id: providerOrderId,
            amount: 20000,
          },
        },
      },
    });
    const sig = crypto
      .createHmac('sha256', ENV.RAZORPAY_WEBHOOK_SECRET || 'dev-razorpay-webhook-secret-local')
      .update(Buffer.from(payload, 'utf8'))
      .digest('hex');

    const res = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', evtId)
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body?.data?.handled).toBe(false);
    expect(res.body?.data?.reason).toBe('ORDER_OR_PAYMENT_TERMINAL');

    const latestPayment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(latestPayment.status).toBe(PaymentStatus.REFUNDED);

    const escrowCount = await prisma.escrowLedger.count({ where: { paymentId } });
    expect(escrowCount).toBe(0);

    await prisma.webhookEvent.deleteMany({ where: { providerEventId: evtId } });
  });

  it('does not leak counterparty email in /api/payments or /api/escrow responses', async () => {
    const [payRes, escRes] = await Promise.all([
      request(app).get('/api/payments').set('Authorization', `Bearer ${farmerToken}`),
      request(app).get('/api/escrow').set('Authorization', `Bearer ${buyerToken}`),
    ]);
    expect(payRes.status).toBe(200);
    expect(escRes.status).toBe(200);

    const paySerialized = JSON.stringify(payRes.body);
    const escSerialized = JSON.stringify(escRes.body);
    expect(paySerialized).not.toContain('audit-buyer-');
    expect(escSerialized).not.toContain('audit-farmer-');
  });
});
