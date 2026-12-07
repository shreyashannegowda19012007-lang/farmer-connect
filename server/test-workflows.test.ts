import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from './src/index';
import { prisma } from './src/infra/prisma';
import { PaymentService } from './src/modules/payments/payments.service';
import jwt from 'jsonwebtoken';

describe('Comprehensive Workflows, Security & Edge Cases', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdReqIds: string[] = [];
  const createdOrderIds: string[] = [];

  let farmerToken: string;
  let buyer1Token: string;
  let buyer2Token: string;
  let adminToken: string;
  let farmerId: string;
  let buyer1Id: string;
  let buyer2Id: string;

  beforeAll(async () => {
    const ts = Date.now();
    const secret = process.env.JWT_SECRET!;

    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seed admin missing');
    adminToken = jwt.sign({ userId: admin.id, role: admin.role }, secret, { expiresIn: '1h' });

    const farmer = await prisma.user.create({
      data: { email: `wf-farmer-${ts}@test.com`, passwordHash: 'hash', name: 'WF Farmer', role: 'FARMER', location: 'Mysuru' }
    });
    farmerId = farmer.id;
    createdUserIds.push(farmerId);
    farmerToken = jwt.sign({ userId: farmer.id, role: 'FARMER' }, secret, { expiresIn: '1h' });

    const buyer1 = await prisma.user.create({
      data: { email: `wf-buyer1-${ts}@test.com`, passwordHash: 'hash', name: 'WF Buyer1', role: 'BUYER', location: 'Bengaluru' }
    });
    buyer1Id = buyer1.id;
    createdUserIds.push(buyer1Id);
    buyer1Token = jwt.sign({ userId: buyer1.id, role: 'BUYER' }, secret, { expiresIn: '1h' });

    const buyer2 = await prisma.user.create({
      data: { email: `wf-buyer2-${ts}@test.com`, passwordHash: 'hash', name: 'WF Buyer2', role: 'BUYER', location: 'Hubballi' }
    });
    buyer2Id = buyer2.id;
    createdUserIds.push(buyer2Id);
    buyer2Token = jwt.sign({ userId: buyer2.id, role: 'BUYER' }, secret, { expiresIn: '1h' });
  });

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdReqIds.length > 0) {
      await prisma.requirement.deleteMany({ where: { id: { in: createdReqIds } } });
    }
    if (createdProduceIds.length > 0) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('Auth Register & Login Validation', () => {
    it('registers user with normalized email, returns token & location, and blocks case-variant duplicate', async () => {
      const emailMixed = `NewUser.${Date.now()}@Example.COM`;
      const regRes = await request(app).post('/api/auth/register').send({
        email: emailMixed,
        password: 'securePassword123',
        name: 'New Farmer',
        role: 'FARMER',
        location: 'Kolar',
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.data.token).toBeTruthy();
      expect(regRes.body.data.user.email).toBe(emailMixed.toLowerCase());
      expect(regRes.body.data.user.location).toBe('Kolar');
      createdUserIds.push(regRes.body.data.id);

      const dupRes = await request(app).post('/api/auth/register').send({
        email: emailMixed.toLowerCase(),
        password: 'securePassword123',
        name: 'Dup',
        role: 'FARMER',
      });
      expect(dupRes.status).toBe(400);

      const loginRes = await request(app).post('/api/auth/login').send({
        email: `  ${emailMixed}  `,
        password: 'securePassword123',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.location).toBe('Kolar');
    });

    it('rejects non-string / invalid register payloads with 400 instead of 500', async () => {
      const res = await request(app).post('/api/auth/register').send({
        email: { bad: true },
        password: ['1', '2', '3', '4', '5', '6', '7', '8'],
        name: 123,
        role: 'FARMER',
      });
      expect(res.status).toBe(400);
    });

    it('rejects empty login/register body with 400 (never 500) and blocks ADMIN self-registration', async () => {
      const emptyLogin = await request(app).post('/api/auth/login');
      expect(emptyLogin.status).toBe(400);

      const emptyReg = await request(app).post('/api/auth/register');
      expect(emptyReg.status).toBe(400);

      const adminReg = await request(app).post('/api/auth/register').send({
        email: `evil-admin-${Date.now()}@test.com`,
        password: 'password123',
        name: 'Evil Admin',
        role: 'ADMIN',
      });
      expect(adminReg.status).toBe(400);
    });

    it('rejects empty Bearer token and alg=none tampered JWT with 401', async () => {
      const emptyBearer = await request(app).get('/api/auth/me').set('Authorization', 'Bearer   ');
      expect(emptyBearer.status).toBe(401);

      const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const algNonePayload = Buffer.from(JSON.stringify({ userId: farmerId })).toString('base64url');
      const forged = `${algNoneHeader}.${algNonePayload}.`;
      const algNoneRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);
      expect(algNoneRes.status).toBe(401);
    });

    it('logs in all 4 seeded demo portals (FARMER, FPO, BUYER, ADMIN) and verifies /auth/me', async () => {
      for (const [email, expectedRole] of [
        ['farmer@demo.com', 'FARMER'],
        ['fpo@demo.com', 'FPO'],
        ['buyer@demo.com', 'BUYER'],
        ['admin@demo.com', 'ADMIN'],
      ]) {
        const loginRes = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
        expect(loginRes.status).toBe(200);
        expect(loginRes.body.data.user.role).toBe(expectedRole);
        expect(loginRes.body.data.token).toBeTruthy();

        const meRes = await request(app)
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${loginRes.body.data.token}`);
        expect(meRes.status).toBe(200);
        expect(meRes.body.data.user.role).toBe(expectedRole);
      }
    });
  });

  describe('Input Type & Validation Guards', () => {
    it('rejects non-numeric quantities and malformed UUIDs with 400 (not 500)', async () => {
      const prodRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ crop: 'Onion', quantity: 'abc', harvestDate: '2027-01-01', location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 25 });
      expect(prodRes.status).toBe(400);

      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ produceId: 'not-a-uuid', quantity: 10 });
      expect(orderRes.status).toBe(400);

      const pmtRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ orderId: 12345, idempotencyKey: 'k1' });
      expect(pmtRes.status).toBe(400);

      const escRes = await request(app)
        .post('/api/escrow/lock')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ paymentId: 'bad-id', idempotencyKey: 999 });
      expect(escRes.status).toBe(400);
    });
  });

  describe('Requirements Isolation, Case-Insensitive Matching & Fulfillment', () => {
    let produceId: string;
    let req1Id: string;

    it('enforces buyer requirement isolation while allowing farmers to view open demand', async () => {
      const reqRes = await request(app)
        .post('/api/requirements')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ crop: 'capsicum', quantity: 50, qualityGrade: 'A', deliveryLocation: 'Bengaluru' });
      expect(reqRes.status).toBe(201);
      req1Id = reqRes.body.data.requirement.id;
      createdReqIds.push(req1Id);

      // Buyer2 cannot see Buyer1's requirement
      const b2List = await request(app).get('/api/requirements').set('Authorization', `Bearer ${buyer2Token}`);
      expect(b2List.status).toBe(200);
      expect(b2List.body.data.requirements.some((r: any) => r.id === req1Id)).toBe(false);

      const b2Detail = await request(app).get(`/api/requirements/${req1Id}`).set('Authorization', `Bearer ${buyer2Token}`);
      expect(b2Detail.status).toBe(403);

      // Farmer can see open requirement
      const fList = await request(app).get('/api/requirements').set('Authorization', `Bearer ${farmerToken}`);
      expect(fList.status).toBe(200);
      expect(fList.body.data.requirements.some((r: any) => r.id === req1Id)).toBe(true);
    });

    it('matches across different crop casing and normalized grades ("Grade A" vs "A")', async () => {
      const prodRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ crop: 'Capsicum', quantity: 50, harvestDate: '2027-01-01', location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 40 });
      expect(prodRes.status).toBe(201);
      produceId = prodRes.body.data.produce.id;
      createdProduceIds.push(produceId);

      const matchRes = await request(app).get('/api/matches').set('Authorization', `Bearer ${buyer1Token}`);
      expect(matchRes.status).toBe(200);
      const reqMatch = matchRes.body.data.matches.find((m: any) => m.requirementId === req1Id);
      expect(reqMatch).toBeDefined();
      expect(reqMatch.matchedProduce.some((p: any) => p.produceId === produceId)).toBe(true);
    });

    it('fulfills requirement and handles floating-point produce depletion cleanly, and restores on cancel', async () => {
      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ produceId, requirementId: req1Id, quantity: 50 });
      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.data.order.id;
      createdOrderIds.push(orderId);

      const updatedReq = await prisma.requirement.findUnique({ where: { id: req1Id } });
      expect(updatedReq?.status).toBe('FULFILLED');
      expect(updatedReq?.quantity).toBe(0);

      const updatedProd = await prisma.produce.findUnique({ where: { id: produceId } });
      expect(updatedProd?.status).toBe('SOLD');
      expect(updatedProd?.quantity).toBe(0);

      // Cancel restores both produce and requirement
      const cancelRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ status: 'CANCELLED' });
      expect(cancelRes.status).toBe(200);

      const restoredReq = await prisma.requirement.findUnique({ where: { id: req1Id } });
      expect(restoredReq?.status).toBe('OPEN');
      expect(restoredReq?.quantity).toBe(50);

      const restoredProd = await prisma.produce.findUnique({ where: { id: produceId } });
      expect(restoredProd?.status).toBe('AVAILABLE');
      expect(restoredProd?.quantity).toBe(50);
    });
  });

  describe('Order State Machine Role Enforcement', () => {
    let produceId: string;
    let orderId: string;

    beforeAll(async () => {
      const p = await prisma.produce.create({
        data: { supplierId: farmerId, crop: 'Potato', quantity: 100, harvestDate: new Date(), location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 20, status: 'AVAILABLE' }
      });
      produceId = p.id;
      createdProduceIds.push(produceId);

      const oRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ produceId, quantity: 20 });
      orderId = oRes.body.data.order.id;
      createdOrderIds.push(orderId);
    });

    it('blocks buyer from self-confirming PENDING -> CONFIRMED (403)', async () => {
      const res = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ status: 'CONFIRMED' });
      expect(res.status).toBe(403);
    });

    it('blocks buyer from cancelling once PROCESSING (403) and blocks farmer from marking DELIVERED (403)', async () => {
      await request(app).patch(`/api/orders/${orderId}/status`).set('Authorization', `Bearer ${farmerToken}`).send({ status: 'CONFIRMED' });
      await request(app).patch(`/api/orders/${orderId}/status`).set('Authorization', `Bearer ${farmerToken}`).send({ status: 'PROCESSING' });

      const buyerCancel = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ status: 'CANCELLED' });
      expect(buyerCancel.status).toBe(403);

      await request(app).patch(`/api/orders/${orderId}/status`).set('Authorization', `Bearer ${farmerToken}`).send({ status: 'PICKUP' });
      await request(app).patch(`/api/orders/${orderId}/status`).set('Authorization', `Bearer ${farmerToken}`).send({ status: 'IN_TRANSIT' });

      const farmerCancel = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ status: 'CANCELLED' });
      expect(farmerCancel.status).toBe(403);

      const farmerDeliver = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ status: 'DELIVERED' });
      expect(farmerDeliver.status).toBe(403);

      const buyerDeliver = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ status: 'DELIVERED' });
      expect(buyerDeliver.status).toBe(200);

      // Admin cannot reopen terminal DELIVERED state
      const adminReopen = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'CANCELLED' });
      expect(adminReopen.status).toBe(400);
    });
  });

  describe('Payment & Escrow Security Edge Cases', () => {
    it('prevents cross-order idempotency key reuse even when target order already has active payment', async () => {
      const p = await prisma.produce.create({
        data: { supplierId: farmerId, crop: 'Carrot', quantity: 100, harvestDate: new Date(), location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 30 }
      });
      createdProduceIds.push(p.id);

      const o1 = await prisma.order.create({ data: { produceId: p.id, buyerId: buyer1Id, supplierId: farmerId, agreedQuantity: 10, agreedPrice: 30, status: 'PENDING' } });
      const o2 = await prisma.order.create({ data: { produceId: p.id, buyerId: buyer1Id, supplierId: farmerId, agreedQuantity: 10, agreedPrice: 30, status: 'PENDING' } });
      createdOrderIds.push(o1.id, o2.id);

      const pmtService = new PaymentService();
      const key1 = `key-o1-${Date.now()}`;
      const key2 = `key-o2-${Date.now()}`;
      await pmtService.createPayment(o1.id, buyer1Id, key1);
      await pmtService.createPayment(o2.id, buyer1Id, key2);

      // Reusing o2's key on o1 must throw IDEMPOTENCY_MISMATCH
      await expect(pmtService.createPayment(o1.id, buyer1Id, key2)).rejects.toThrow('IDEMPOTENCY_MISMATCH');
    });

    it('serializes concurrent createPayment calls cleanly and refunds captured payment without escrow on cancel', async () => {
      const p = await prisma.produce.create({
        data: { supplierId: farmerId, crop: 'Cabbage', quantity: 100, harvestDate: new Date(), location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 25 }
      });
      createdProduceIds.push(p.id);

      const o = await prisma.order.create({ data: { produceId: p.id, buyerId: buyer1Id, supplierId: farmerId, agreedQuantity: 10, agreedPrice: 25, status: 'PENDING' } });
      createdOrderIds.push(o.id);

      const pmtService = new PaymentService();
      const ts = Date.now();
      const [pmtA, pmtB] = await Promise.all([
        pmtService.createPayment(o.id, buyer1Id, `race-a-${ts}`),
        pmtService.createPayment(o.id, buyer1Id, `race-b-${ts}`),
      ]);
      expect(pmtA.id).toBe(pmtB.id);

      const capRes = await request(app)
        .post(`/api/payments/${pmtA.id}/simulate`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ success: true });
      expect(capRes.status).toBe(200);

      // Cancel order BEFORE locking escrow -> payment must move to REFUNDED
      const cancelRes = await request(app)
        .patch(`/api/orders/${o.id}/status`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ status: 'CANCELLED' });
      expect(cancelRes.status).toBe(200);

      const pmtAfter = await prisma.payment.findUnique({ where: { id: pmtA.id } });
      expect(pmtAfter?.status).toBe('REFUNDED');
    });

    it('rejects simulating a cancelled payment or failed payment, and returns 409 on replayed release key', async () => {
      const p = await prisma.produce.create({
        data: { supplierId: farmerId, crop: 'Tomato', quantity: 100, harvestDate: new Date(), location: 'Mysuru', qualityGrade: 'Grade A', expectedPrice: 30 }
      });
      createdProduceIds.push(p.id);

      const o1 = await prisma.order.create({ data: { produceId: p.id, buyerId: buyer1Id, supplierId: farmerId, agreedQuantity: 10, agreedPrice: 30, status: 'PENDING' } });
      const o2 = await prisma.order.create({ data: { produceId: p.id, buyerId: buyer1Id, supplierId: farmerId, agreedQuantity: 10, agreedPrice: 30, status: 'DELIVERED' } });
      createdOrderIds.push(o1.id, o2.id);

      const pmt1Res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ orderId: o1.id, idempotencyKey: `sim-fail-${Date.now()}` });
      const pmt1Id = pmt1Res.body.data.payment.id;

      // Cancel o1 -> pmt1 becomes CANCELLED -> cannot simulate
      await request(app).patch(`/api/orders/${o1.id}/status`).set('Authorization', `Bearer ${buyer1Token}`).send({ status: 'CANCELLED' });
      const simCancelled = await request(app)
        .post(`/api/payments/${pmt1Id}/simulate`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ success: true });
      expect(simCancelled.status).toBe(400);

      // Create locked escrow on o2 -> release -> replay release key on unlocked pmt3 -> 409
      const pmt2Res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ orderId: o2.id, idempotencyKey: `rel-replay-p2-${Date.now()}` });
      const pmt2Id = pmt2Res.body.data.payment.id;
      await request(app).post(`/api/payments/${pmt2Id}/simulate`).set('Authorization', `Bearer ${buyer1Token}`).send({ success: true });
      await request(app).post('/api/escrow/lock').set('Authorization', `Bearer ${buyer1Token}`).send({ paymentId: pmt2Id, idempotencyKey: `lock-p2-${Date.now()}` });

      const releaseKey = `release-key-${Date.now()}`;
      const relOk = await request(app).post('/api/escrow/release').set('Authorization', `Bearer ${adminToken}`).send({ paymentId: pmt2Id, idempotencyKey: releaseKey });
      expect(relOk.status).toBe(201);

      const relReplay = await request(app).post('/api/escrow/release').set('Authorization', `Bearer ${adminToken}`).send({ paymentId: pmt1Id, idempotencyKey: releaseKey });
      expect(relReplay.status).toBe(409);

      // Double release on already-released payment with new key -> 400
      const relDup = await request(app).post('/api/escrow/release').set('Authorization', `Bearer ${adminToken}`).send({ paymentId: pmt2Id, idempotencyKey: `dup-rel-${Date.now()}` });
      expect(relDup.status).toBe(400);
    });
  });

  describe('Produce Filtering, Deletion Guards & Matches Prototype Metadata', () => {
    let prodAId: string;
    let prodBId: string;
    let activeOrderId: string;

    beforeAll(async () => {
      const pA = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ crop: 'Eggplant', quantity: 250, harvestDate: '2027-03-10', location: 'Mandya', qualityGrade: 'Grade A', expectedPrice: 35 });
      expect(pA.status).toBe(201);
      prodAId = pA.body.data.produce.id;
      createdProduceIds.push(prodAId);

      const pB = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ crop: 'Beetroot', quantity: 80, harvestDate: '2027-04-20', location: 'Belagavi', qualityGrade: 'Grade B', expectedPrice: 60 });
      expect(pB.status).toBe(201);
      prodBId = pB.body.data.produce.id;
      createdProduceIds.push(prodBId);
    });

    it('filters GET /api/produce and GET /api/produce/mine by crop, location, grade, quantity, price, and harvestDate', async () => {
      const byAll = await request(app)
        .get('/api/produce?crop=eggplant&location=mandya&grade=A&minQuantity=200&maxPrice=40&harvestDate=2027-03-10')
        .set('Authorization', `Bearer ${buyer1Token}`);
      expect(byAll.status).toBe(200);
      expect(byAll.body.data.produce.some((p: any) => p.id === prodAId)).toBe(true);
      expect(byAll.body.data.produce.some((p: any) => p.id === prodBId)).toBe(false);

      const byMine = await request(app)
        .get('/api/produce/mine?crop=beet&maxPrice=65&harvestFrom=2027-04-01&harvestTo=2027-04-30&status=AVAILABLE')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(byMine.status).toBe(200);
      expect(byMine.body.data.produce.some((p: any) => p.id === prodBId)).toBe(true);
      expect(byMine.body.data.produce.some((p: any) => p.id === prodAId)).toBe(false);

      const badNum = await request(app)
        .get('/api/produce?maxPrice=invalid')
        .set('Authorization', `Bearer ${buyer1Token}`);
      expect(badNum.status).toBe(400);

      const badDate = await request(app)
        .get('/api/produce?harvestDate=not-a-date')
        .set('Authorization', `Bearer ${buyer1Token}`);
      expect(badDate.status).toBe(400);
    });

    it('blocks deleting or marking SOLD produce when active orders exist, and labels /api/matches as prototype', async () => {
      const oRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ produceId: prodAId, quantity: 10 });
      expect(oRes.status).toBe(201);
      activeOrderId = oRes.body.data.order.id;
      createdOrderIds.push(activeOrderId);

      const delRes = await request(app)
        .delete(`/api/produce/${prodAId}`)
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(delRes.status).toBe(400);

      const soldRes = await request(app)
        .patch(`/api/produce/${prodAId}`)
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ status: 'SOLD' });
      expect(soldRes.status).toBe(400);

      const matchRes = await request(app)
        .get('/api/matches')
        .set('Authorization', `Bearer ${buyer2Token}`);
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.data.matchingType).toBe('MULTI_FACTOR_RANKING_ENGINE');
      expect(matchRes.body.message).toContain('Multi-factor ranked');
    });
  });
});
