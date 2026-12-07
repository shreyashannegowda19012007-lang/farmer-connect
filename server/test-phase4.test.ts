import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { AuditAction, EscrowEntryType, FulfillmentMode, OrderStatus, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, resetRedisTestCounters } from './src/infra/redis';
import {
  applyBpsHalfUp,
  calculateFeeBreakdown,
  calculatePolicyCancellationSplit,
} from './src/modules/payments/feeCalculator';

function signWebhookPayload(rawJson: string): string {
  const secret = ENV.RAZORPAY_WEBHOOK_SECRET || 'test-razorpay-webhook-secret-32chars';
  return crypto.createHmac('sha256', secret).update(Buffer.from(rawJson, 'utf8')).digest('hex');
}

function signCheckoutPayload(providerOrderId: string, providerPaymentId: string): string {
  const secret = ENV.RAZORPAY_WEBHOOK_SECRET || 'test-razorpay-webhook-secret-32chars';
  return crypto.createHmac('sha256', secret).update(`${providerOrderId}|${providerPaymentId}`).digest('hex');
}

describe('Phase 4: Razorpay Route/Mock, HMAC Webhooks, Payouts, GST Invoices, Refunds & Reconciliation', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdWebhookEventIds: string[] = [];
  const createdBatchIds: string[] = [];
  const createdReconIds: string[] = [];

  let adminToken: string;
  let farmer1Id: string;
  let farmer1Token: string;
  let buyer1Id: string;
  let buyer1Token: string;
  let buyer2Id: string;
  let buyer2Token: string;
  let travellerId: string;
  let travellerToken: string;
  let prodId: string;

  beforeAll(async () => {
    await resetRedisTestCounters('lock:');
    const secret = process.env.JWT_SECRET!;
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seed admin missing');
    adminToken = jwt.sign({ userId: admin.id }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const ts = Date.now();
    const farmer = await prisma.user.create({
      data: {
        email: `p4-farmer-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase4 Farmer',
        role: Role.FARMER,
        location: 'Ramanagara, Karnataka',
        verificationStatus: VerificationStatus.VERIFIED,
        farmerProfile: {
          create: {
            displayName: 'Phase4 Orchards',
            village: 'Bidadi',
            district: 'Ramanagara',
            state: 'Karnataka',
            pincode: '562109',
            razorpayLinkedAccountId: `acc_test_p4_${ts}`,
            payoutsEnabled: true,
          },
        },
      },
    });
    farmer1Id = farmer.id;
    createdUserIds.push(farmer1Id);
    farmer1Token = jwt.sign({ userId: farmer1Id }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const b1 = await prisma.user.create({
      data: { email: `p4-buyer1-${ts}@test.com`, passwordHash: 'hash', name: 'Phase4 Buyer 1', role: Role.BUYER, location: 'Bengaluru' },
    });
    buyer1Id = b1.id;
    createdUserIds.push(buyer1Id);
    buyer1Token = jwt.sign({ userId: buyer1Id }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const b2 = await prisma.user.create({
      data: { email: `p4-buyer2-${ts}@test.com`, passwordHash: 'hash', name: 'Phase4 Buyer 2', role: Role.BUYER, location: 'Hubballi' },
    });
    buyer2Id = b2.id;
    createdUserIds.push(buyer2Id);
    buyer2Token = jwt.sign({ userId: buyer2Id }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const trav = await prisma.user.create({
      data: { email: `p4-trav-${ts}@test.com`, passwordHash: 'hash', name: 'Phase4 Traveller', role: Role.TRAVELLER, location: 'Bengaluru', phoneVerified: true },
    });
    travellerId = trav.id;
    createdUserIds.push(travellerId);
    travellerToken = jwt.sign({ userId: travellerId }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const produce = await prisma.produce.create({
      data: {
        supplierId: farmer1Id,
        crop: 'Sapota',
        quantity: 500,
        harvestDate: new Date(),
        location: 'Ramanagara, Karnataka',
        pickupPointName: 'Bidadi Express Layby',
        qualityGrade: 'Grade A',
        expectedPrice: 100,
        status: 'AVAILABLE',
      },
    });
    prodId = produce.id;
    createdProduceIds.push(prodId);
  });

  afterAll(async () => {
    await closeQueues();

    if (createdBatchIds.length > 0) {
      await prisma.farmerPayout.updateMany({
        where: { settlementBatchId: { in: createdBatchIds } },
        data: { settlementBatchId: null },
      });
      await prisma.settlementBatch.deleteMany({ where: { id: { in: createdBatchIds } } });
    }
    if (createdOrderIds.length > 0) {
      await prisma.gstInvoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.farmerPayout.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.refund.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.handoverRecord.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdWebhookEventIds.length > 0) {
      await prisma.webhookEvent.deleteMany({ where: { providerEventId: { in: createdWebhookEventIds } } });
    }
    if (createdReconIds.length > 0) {
      await prisma.reconciliationRun.deleteMany({ where: { id: { in: createdReconIds } } });
    }
    if (createdProduceIds.length > 0) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.farmerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('lock:');
    await closeRedis();
  });

  it('1. Fee & GST engine preserves exact integer paise invariants across intra/inter-state and odd paise splits', () => {
    const intraOdd = calculateFeeBreakdown({
      grossAmountPaise: 1003,
      isInterState: false,
      commissionBps: 500,
      gstOnCommissionBps: 1800,
    });
    expect(intraOdd.platformFeePaise).toBe(50);
    expect(intraOdd.gstOnFeePaise).toBe(9);
    // Explicit odd-paisa remainder allocation: 4 + 5 === 9
    expect(intraOdd.cgstPaise).toBe(4);
    expect(intraOdd.sgstPaise).toBe(5);
    expect(intraOdd.igstPaise).toBe(0);
    expect(intraOdd.platformFeePaise + intraOdd.gstOnFeePaise + intraOdd.netFarmerPayoutPaise).toBe(1003);

    const inter = calculateFeeBreakdown({
      grossAmountPaise: 23359,
      isInterState: true,
    });
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.igstPaise).toBe(inter.gstOnFeePaise);
    expect(inter.platformFeePaise + inter.gstOnFeePaise + inter.netFarmerPayoutPaise).toBe(23359);

    expect(applyBpsHalfUp(1000, 555)).toBe(56); // 55.5 rounds half-up to 56 paise

    const lateSplit = calculatePolicyCancellationSplit(100000, 'LATE_CANCEL', 1000);
    expect(lateSplit.cancellationFeePaise).toBe(10000);
    expect(lateSplit.refundAmountPaise).toBe(90000);
  });

  it('2. Exposes public mode disclosure, blocks live-mode simulation, and enforces webhook HMAC + replay protection', async () => {
    const cfgRes = await request(app).get('/api/payments/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.mode).toBe('SIMULATED');
    expect(cfgRes.body.data.isSimulation).toBe(true);
    expect(JSON.stringify(cfgRes.body)).not.toContain('RAZORPAY_KEY_SECRET');
    expect(JSON.stringify(cfgRes.body)).not.toContain('WEBHOOK_SECRET');

    // Create a RESERVED route-pickup order
    const order = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId: travellerId,
        supplierId: farmer1Id,
        fulfillmentMode: FulfillmentMode.ROUTE_PICKUP,
        pickupWindowStart: new Date(Date.now() + 12 * 3600_000),
        pickupWindowEnd: new Date(Date.now() + 14 * 3600_000),
        agreedQuantity: 10,
        agreedPrice: 100, // 100000 paise
        status: OrderStatus.RESERVED,
      },
    });
    createdOrderIds.push(order.id);

    const pmtRes = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ orderId: order.id, idempotencyKey: `p4-wh-${Date.now()}` });
    expect(pmtRes.status).toBe(201);
    const payment = pmtRes.body.data.payment;
    expect(payment.amount).toBe(100000);
    expect(payment.platformFeePaise).toBe(5000);
    expect(payment.gstOnFeePaise).toBe(900);
    expect(payment.netFarmerPayoutPaise).toBe(94100);

    // Block simulation when configured for LIVE Razorpay mode
    const prevProv = process.env.PAYMENT_PROVIDER;
    const prevMode = process.env.RAZORPAY_MODE;
    try {
      process.env.PAYMENT_PROVIDER = 'razorpay';
      process.env.RAZORPAY_MODE = 'live';
      const liveSimBlock = await request(app)
        .post(`/api/payments/${payment.id}/simulate`)
        .set('Authorization', `Bearer ${travellerToken}`)
        .send({ success: true });
      expect(liveSimBlock.status).toBe(403);
    } finally {
      if (prevProv === undefined) delete process.env.PAYMENT_PROVIDER;
      else process.env.PAYMENT_PROVIDER = prevProv;
      if (prevMode === undefined) delete process.env.RAZORPAY_MODE;
      else process.env.RAZORPAY_MODE = prevMode;
    }

    // Tampered webhook signature -> 401 + AuditLog WEBHOOK_SIGNATURE_INVALID
    const evtId = `evt_wh_${Date.now()}`;
    createdWebhookEventIds.push(evtId);
    const webhookJson = JSON.stringify({
      id: evtId,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_wh_${Date.now()}`,
            order_id: payment.providerOrderId,
            amount: 100000,
            notes: { orderId: order.id },
          },
        },
      },
    });

    const badSigRes = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', '0000000000000000000000000000000000000000000000000000000000000000')
      .set('x-razorpay-event-id', evtId)
      .send(webhookJson);
    expect(badSigRes.status).toBe(401);

    const invalidAudit = await prisma.auditLog.findFirst({
      where: { action: AuditAction.WEBHOOK_SIGNATURE_INVALID },
      orderBy: { createdAt: 'desc' },
    });
    expect(invalidAudit).toBeTruthy();

    // Non-JSON content-type rejected with 400
    const nonJsonRes = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'text/plain')
      .send('not-json');
    expect(nonJsonRes.status).toBe(400);

    // Valid HMAC webhook captures payment, locks escrow, confirms route-pickup order & creates BUYER_RECEIPT
    const validSig = signWebhookPayload(webhookJson);
    const whOk = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', evtId)
      .send(webhookJson);
    expect(whOk.status).toBe(200);
    expect(whOk.body.data.duplicate).toBe(false);
    expect(whOk.body.data.handled).toBe(true);

    // Replaying exact same providerEventId returns 200 duplicate:true without duplicating ledger rows
    const whReplay = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', evtId)
      .send(webhookJson);
    expect(whReplay.status).toBe(200);
    expect(whReplay.body.data.duplicate).toBe(true);

    const lockCount = await prisma.escrowLedger.count({
      where: { paymentId: payment.id, entryType: EscrowEntryType.ESCROW_LOCKED },
    });
    expect(lockCount).toBe(1);

    const refreshedOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { handoverRecord: true },
    });
    expect(refreshedOrder?.status).toBe(OrderStatus.CONFIRMED);
    expect(refreshedOrder?.handoverRecord).toBeTruthy();

    // Complete pickup handover -> Admin releases escrow -> FarmerPayout + COMMISSION_TAX_INVOICE -> Settlement Batch CSV
    const passRes = await request(app)
      .get(`/api/orders/${order.id}/handover`)
      .set('Authorization', `Bearer ${travellerToken}`);
    expect(passRes.status).toBe(200);

    const confirmRes = await request(app)
      .post(`/api/orders/${order.id}/handover/confirm`)
      .set('Authorization', `Bearer ${farmer1Token}`)
      .send({ otp: passRes.body.data.handover.otp });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.order.status).toBe('PICKED_UP');

    const releaseRes = await request(app)
      .post('/api/escrow/release')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentId: payment.id, idempotencyKey: `rel-p4-${Date.now()}` });
    expect(releaseRes.status).toBe(201);

    const farmerPayoutsRes = await request(app)
      .get('/api/payouts/mine')
      .set('Authorization', `Bearer ${farmer1Token}`);
    expect(farmerPayoutsRes.status).toBe(200);
    const myPayout = farmerPayoutsRes.body.data.payouts.find((p: any) => p.orderId === order.id);
    expect(myPayout).toBeTruthy();
    expect(myPayout.grossAmountPaise).toBe(100000);
    expect(myPayout.platformFeePaise).toBe(5000);
    expect(myPayout.gstOnFeePaise).toBe(900);
    expect(myPayout.netPayoutPaise).toBe(94100);
    expect(myPayout.status).toBe('TRANSFERRED');
    expect(myPayout.providerTransferId).toBeTruthy();

    const farmerInvRes = await request(app)
      .get('/api/invoices/mine')
      .set('Authorization', `Bearer ${farmer1Token}`);
    expect(farmerInvRes.status).toBe(200);
    const commInv = farmerInvRes.body.data.invoices.find(
      (i: any) => i.orderId === order.id && i.invoiceType === 'COMMISSION_TAX_INVOICE'
    );
    expect(commInv).toBeTruthy();
    expect(commInv.invoiceNumber).toMatch(/^FC-\d{4}-\d{2}-\d{6}$/);

    // Generate Settlement Batch & export CSV
    const batchRes = await request(app)
      .post('/api/admin/settlements/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(batchRes.status).toBe(201);
    const batch = batchRes.body.data.batch;
    createdBatchIds.push(batch.id);
    expect(batch.totalPayoutsCount).toBeGreaterThanOrEqual(1);

    const csvRes = await request(app)
      .get(`/api/admin/settlements/${batch.id}/export?format=csv`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain(batch.batchCode);
    expect(csvRes.text).toContain('94100');
  });

  it('3. Enforces checkout verification, late cancel & no-show refunds, dispute partial refunds, concurrency lock, and IDOR/RBAC', async () => {
    // Checkout signature verify flow + Late cancel (<2h before window)
    const lateOrder = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId: travellerId,
        supplierId: farmer1Id,
        fulfillmentMode: FulfillmentMode.ROUTE_PICKUP,
        pickupWindowStart: new Date(Date.now() + 30 * 60_000), // < 2h -> 10% late fee
        pickupWindowEnd: new Date(Date.now() + 90 * 60_000),
        agreedQuantity: 5,
        agreedPrice: 100, // 50000 paise
        status: OrderStatus.RESERVED,
      },
    });
    createdOrderIds.push(lateOrder.id);

    const latePmtRes = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ orderId: lateOrder.id, idempotencyKey: `late-pmt-${Date.now()}` });
    const latePmt = latePmtRes.body.data.payment;

    // Tampered checkout signature -> 401
    const badVerify = await request(app)
      .post(`/api/payments/${latePmt.id}/verify`)
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ providerOrderId: latePmt.providerOrderId, providerPaymentId: 'pay_chk_1', signature: 'bad_sig' });
    expect(badVerify.status).toBe(401);

    // Valid checkout signature -> 200 CAPTURED
    const chkPayId = `pay_chk_${Date.now()}`;
    const goodSig = signCheckoutPayload(latePmt.providerOrderId, chkPayId);
    const goodVerify = await request(app)
      .post(`/api/payments/${latePmt.id}/verify`)
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ providerOrderId: latePmt.providerOrderId, providerPaymentId: chkPayId, signature: goodSig });
    expect(goodVerify.status).toBe(200);
    expect(goodVerify.body.data.payment.status).toBe('CAPTURED');

    // Lock escrow -> CONFIRMED
    const lockLate = await request(app)
      .post('/api/escrow/lock')
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ paymentId: latePmt.id, idempotencyKey: `lock-late-${Date.now()}` });
    expect(lockLate.status).toBe(201);

    // IDOR pen-test: buyer2 cannot view traveller's BUYER_RECEIPT invoice or payouts or admin endpoints
    const travInvs = await request(app)
      .get('/api/invoices/mine')
      .set('Authorization', `Bearer ${travellerToken}`);
    const lateInv = travInvs.body.data.invoices.find((i: any) => i.orderId === lateOrder.id);
    expect(lateInv).toBeTruthy();

    const idorInv = await request(app)
      .get(`/api/invoices/${lateInv.id}`)
      .set('Authorization', `Bearer ${buyer2Token}`);
    expect(idorInv.status).toBe(403);

    const idorDl = await request(app)
      .get(`/api/invoices/${lateInv.id}/download`)
      .set('Authorization', `Bearer ${buyer2Token}`);
    expect(idorDl.status).toBe(403);

    const buyerPayoutForbidden = await request(app)
      .get('/api/payouts/mine')
      .set('Authorization', `Bearer ${buyer2Token}`);
    expect(buyerPayoutForbidden.status).toBe(403);

    // Traveller cancels late -> 10% (5000 paise) fee, 45000 paise refund + CREDIT_NOTE
    const cancelLateRes = await request(app)
      .patch(`/api/orders/${lateOrder.id}/status`)
      .set('Authorization', `Bearer ${travellerToken}`)
      .send({ status: 'CANCELLED' });
    expect(cancelLateRes.status).toBe(200);

    const lateRefundRows = await prisma.refund.findMany({ where: { orderId: lateOrder.id } });
    expect(lateRefundRows).toHaveLength(1);
    expect(lateRefundRows[0].amountPaise).toBe(45000);
    expect(lateRefundRows[0].cancellationFeePaise).toBe(5000);
    expect(lateRefundRows[0].reason).toBe('TRAVELLER_LATE_CANCEL');

    // B2B Dispute Partial Refund + Concurrent Over-Refund Race Guard
    const b2bOrder = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId: buyer1Id,
        supplierId: farmer1Id,
        fulfillmentMode: FulfillmentMode.B2B_DELIVERY,
        agreedQuantity: 10,
        agreedPrice: 100, // 100000 paise
        status: OrderStatus.DELIVERED,
      },
    });
    createdOrderIds.push(b2bOrder.id);

    const b2bPmt = (
      await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ orderId: b2bOrder.id, idempotencyKey: `b2b-pmt-${Date.now()}` })
    ).body.data.payment;

    await request(app)
      .post(`/api/payments/${b2bPmt.id}/simulate`)
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({ success: true });
    await request(app)
      .post('/api/escrow/lock')
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({ paymentId: b2bPmt.id, idempotencyKey: `b2b-lock-${Date.now()}` });

    // Non-admin cannot issue dispute refund
    const nonAdminRefund = await request(app)
      .post(`/api/admin/orders/${b2bOrder.id}/refund`)
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({ amountPaise: 10000, notes: 'Trying refund', idempotencyKey: `na-ref-${Date.now()}` });
    expect(nonAdminRefund.status).toBe(403);

    // Float / non-integer / negative / over-refund rejections
    const floatRefund = await request(app)
      .post(`/api/admin/orders/${b2bOrder.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaise: 100.5, notes: 'Float attempt', idempotencyKey: `flt-ref-${Date.now()}` });
    expect(floatRefund.status).toBe(400);

    const overRefund = await request(app)
      .post(`/api/admin/orders/${b2bOrder.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaise: 150000, notes: 'Over refund attempt', idempotencyKey: `ovr-ref-${Date.now()}` });
    expect(overRefund.status).toBe(400);

    // Concurrent race: two 70000-paise partial refunds against 100000 paise -> only ONE can succeed
    const [race1, race2] = await Promise.all([
      request(app)
        .post(`/api/admin/orders/${b2bOrder.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amountPaise: 70000, notes: 'Partial dispute A', idempotencyKey: `rc1-${Date.now()}` }),
      request(app)
        .post(`/api/admin/orders/${b2bOrder.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amountPaise: 70000, notes: 'Partial dispute B', idempotencyKey: `rc2-${Date.now()}` }),
    ]);
    const statuses = [race1.status, race2.status].sort();
    expect(statuses).toEqual([201, 400]);

    // Remaining 30000 paise released cleanly into FarmerPayout!
    const relRem = await request(app)
      .post('/api/escrow/release')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentId: b2bPmt.id, idempotencyKey: `rel-rem-${Date.now()}` });
    expect(relRem.status).toBe(201);

    const remPayout = await prisma.farmerPayout.findUnique({ where: { orderId: b2bOrder.id } });
    expect(remPayout?.grossAmountPaise).toBe(30000);
  });

  it('4. Daily paise-exact reconciliation achieves MATCHED (discrepancyPaise=0) and catches injected mismatches', async () => {
    const cleanRun = await request(app)
      .post('/api/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(cleanRun.status).toBe(200);
    expect(cleanRun.body.data.report.balanced).toBe(true);
    expect(cleanRun.body.data.report.status).toBe('MATCHED');
    expect(cleanRun.body.data.report.discrepancyPaise).toBe(0);
    if (cleanRun.body.data.report.runId) {
      createdReconIds.push(cleanRun.body.data.report.runId);
    }

    // Verify historical runs endpoint
    const historyRes = await request(app)
      .get('/api/admin/reconciliation/runs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.runs.length).toBeGreaterThanOrEqual(1);

    // Temporarily inject a 77-paisa discrepancy to verify reconciliation detector catches it
    const tempOrder = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId: buyer1Id,
        supplierId: farmer1Id,
        agreedQuantity: 2,
        agreedPrice: 50, // 10000 paise
        status: OrderStatus.DELIVERED,
      },
    });
    const tempPmt = await prisma.payment.create({
      data: {
        orderId: tempOrder.id,
        buyerId: buyer1Id,
        amount: 10000,
        status: 'CAPTURED',
        provider: 'mock',
        idempotencyKey: `recon-bad-pmt-${Date.now()}`,
      },
    });
    const tempLock = await prisma.escrowLedger.create({
      data: {
        orderId: tempOrder.id,
        paymentId: tempPmt.id,
        buyerId: buyer1Id,
        supplierId: farmer1Id,
        entryType: EscrowEntryType.ESCROW_LOCKED,
        amount: 9923, // 77 paise short!
        currency: 'INR',
        direction: 'CREDIT',
        idempotencyKey: `recon-bad-lock-${Date.now()}`,
      },
    });

    try {
      const badRun = await request(app)
        .post('/api/admin/reconciliation/run')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(badRun.status).toBe(200);
      expect(badRun.body.data.report.balanced).toBe(false);
      expect(badRun.body.data.report.status).toBe('DISCREPANCY_FOUND');
      expect(badRun.body.data.report.discrepancyPaise).toBe(77);
      if (badRun.body.data.report.runId) {
        createdReconIds.push(badRun.body.data.report.runId);
      }
    } finally {
      await prisma.escrowLedger.delete({ where: { id: tempLock.id } });
      await prisma.payment.delete({ where: { id: tempPmt.id } });
      await prisma.order.delete({ where: { id: tempOrder.id } });
    }
  });
});
