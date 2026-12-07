import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { AuditAction, OrderStatus, ReservationStatus, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, resetRedisTestCounters } from './src/infra/redis';

describe('Phase 3: Traveller Trips, PostGIS Corridor, Redis Stock Locks, Cart/Checkout & OTP/QR Handover', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdTripIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdBookingGroupIds: string[] = [];

  let adminId: string;
  let adminToken: string;
  let farmerId: string;
  let farmerToken: string;
  let traveller1Id: string;
  let traveller1Token: string;
  let traveller2Id: string;
  let traveller2Token: string;

  beforeAll(async () => {
    await resetRedisTestCounters('route:');
    await resetRedisTestCounters('detour:');
    await resetRedisTestCounters('lock:');

    const secret = process.env.JWT_SECRET!;
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seed admin missing');
    adminId = admin.id;
    adminToken = jwt.sign({ userId: admin.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const ts = Date.now();
    const farmer = await prisma.user.create({
      data: {
        email: `p3-farmer-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase3 Corridor Farmer',
        role: Role.FARMER,
        location: 'Channapatna',
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    farmerId = farmer.id;
    createdUserIds.push(farmerId);
    farmerToken = jwt.sign({ userId: farmer.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const t1 = await prisma.user.create({
      data: {
        email: `p3-trav1-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Traveller One',
        role: Role.TRAVELLER,
        location: 'Bengaluru',
        phoneVerified: true,
      },
    });
    traveller1Id = t1.id;
    createdUserIds.push(traveller1Id);
    traveller1Token = jwt.sign({ userId: t1.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const t2 = await prisma.user.create({
      data: {
        email: `p3-trav2-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Traveller Two',
        role: Role.TRAVELLER,
        location: 'Bengaluru',
        phoneVerified: true,
      },
    });
    traveller2Id = t2.id;
    createdUserIds.push(traveller2Id);
    traveller2Token = jwt.sign({ userId: t2.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });
  });

  afterAll(async () => {
    await closeQueues();
    if (createdOrderIds.length > 0) {
      await prisma.handoverRecord.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.stockReservation.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdBookingGroupIds.length > 0) {
      await prisma.bookingGroup.deleteMany({ where: { id: { in: createdBookingGroupIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.stockReservation.deleteMany({ where: { travellerId: { in: createdUserIds } } });
      await prisma.cartItem.deleteMany({ where: { travellerId: { in: createdUserIds } } });
    }
    if (createdTripIds.length > 0) {
      await prisma.trip.deleteMany({ where: { id: { in: createdTripIds } } });
    }
    if (createdProduceIds.length > 0) {
      await prisma.pickupSlot.deleteMany({ where: { produceId: { in: createdProduceIds } } });
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.travellerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('route:');
    await resetRedisTestCounters('detour:');
    await resetRedisTestCounters('lock:');
    await closeRedis();
  });

  it('1. manages Traveller profile, creates NH275 Trip, queries PostGIS corridor produce, excludes off-route stock, and hits Redis cache', async () => {
    // Upsert Traveller profile
    const profRes = await request(app)
      .put('/api/travellers/me/profile')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({
        displayName: 'Arjun Traveler',
        preferredLanguage: 'hi',
        defaultVehicleType: 'SUV',
        vehicleNumber: 'KA01MZ1234',
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.profile.vehicleNumber).toBe('KA01MZ1234');

    // Create an off-corridor Belagavi produce item (~500km away)
    const offRouteRes = await request(app)
      .post('/api/produce')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        crop: 'Sugarcane',
        quantity: 100,
        harvestDate: '2026-12-20',
        location: 'Belagavi Far Off-Route',
        qualityGrade: 'Grade A',
        expectedPrice: 40,
        pickupLat: 15.8497,
        pickupLng: 74.4977,
      });
    expect(offRouteRes.status).toBe(201);
    const offRouteId = offRouteRes.body.data.produce.id;
    createdProduceIds.push(offRouteId);

    // Create Bengaluru -> Mysuru Trip
    const dep = new Date(Date.now() + 6 * 3600_000).toISOString();
    const tripRes = await request(app)
      .post('/api/trips')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({
        originName: 'Bengaluru Majestic',
        originLat: 12.9716,
        originLng: 77.5946,
        destinationName: 'Mysuru Palace',
        destinationLat: 12.2958,
        destinationLng: 76.6394,
        departureTime: dep,
        vehicleType: 'SUV',
        corridorRadiusKm: 12,
      });
    expect(tripRes.status).toBe(201);
    const tripId = tripRes.body.data.trip.id;
    createdTripIds.push(tripId);
    expect(tripRes.body.data.trip.routeDistanceMeters).toBeGreaterThan(100_000);

    // Query corridor produce along Trip (1st call populates Redis detour cache, excludes Belagavi)
    const corr1 = await request(app)
      .get(`/api/trips/${tripId}/corridor-produce?verifiedOnly=true`)
      .set('Authorization', `Bearer ${traveller1Token}`);
    expect(corr1.status).toBe(200);
    const ids1 = corr1.body.data.produce.map((p: any) => p.id);
    expect(ids1).not.toContain(offRouteId);
    expect(corr1.body.data.produce.length).toBeGreaterThanOrEqual(2);
    expect(corr1.body.data.produce[0].detourMinutes).toBeGreaterThanOrEqual(1);
    expect(corr1.body.data.produce[0].estimatedPickupTime).toBeTruthy();

    // 2nd call hits Redis route & detour cache cleanly
    const corr2 = await request(app)
      .get(`/api/trips/${tripId}/corridor-produce?verifiedOnly=true`)
      .set('Authorization', `Bearer ${traveller1Token}`);
    expect(corr2.status).toBe(200);
    expect(corr2.body.data.route.cacheHit).toBe(true);
    expect(corr2.body.data.detourCacheHits).toBeGreaterThan(0);

    // Ad-hoc POST /api/geo/corridor-search also works
    const adhoc = await request(app)
      .post('/api/geo/corridor-search')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({
        originLat: 12.9716,
        originLng: 77.5946,
        destinationLat: 12.2958,
        destinationLng: 76.6394,
        corridorRadiusKm: 10,
        crop: 'mango',
      });
    expect(adhoc.status).toBe(200);
    expect(adhoc.body.data.produce.some((p: any) => p.crop === 'Mango')).toBe(true);
  });

  it('2. serializes concurrent Redis stock reservations with zero overselling and sweeps expired reservations', async () => {
    const start = new Date(Date.now() + 5 * 3600_000);
    const end = new Date(start.getTime() + 2 * 3600_000);

    const prodRes = await request(app)
      .post('/api/produce')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        crop: 'Papaya',
        quantity: 10,
        unit: 'KG',
        listingTier: 'RETAIL_SMALL',
        minOrderQty: 1,
        harvestDate: '2026-12-20',
        location: 'Channapatna',
        qualityGrade: 'Grade A',
        expectedPrice: 60,
        pickupLat: 12.6518,
        pickupLng: 77.2066,
        pickupPointName: 'Channapatna Stall 1',
      });
    expect(prodRes.status).toBe(201);
    const produceId = prodRes.body.data.produce.id;
    createdProduceIds.push(produceId);

    const slotRes = await request(app)
      .post(`/api/produce/${produceId}/slots`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ slotStart: start.toISOString(), slotEnd: end.toISOString(), maxBookings: 4 });
    expect(slotRes.status).toBe(201);
    const slotId = slotRes.body.data.slots[0].id;

    // Two travellers simultaneously reserve 6 kg out of 10 kg total
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/cart/reserve')
        .set('Authorization', `Bearer ${traveller1Token}`)
        .send({ items: [{ produceId, quantity: 6, pickupSlotId: slotId }] }),
      request(app)
        .post('/api/cart/reserve')
        .set('Authorization', `Bearer ${traveller2Token}`)
        .send({ items: [{ produceId, quantity: 6, pickupSlotId: slotId }] }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const activeSum = await prisma.stockReservation.aggregate({
      where: { produceId, status: ReservationStatus.ACTIVE },
      _sum: { quantity: true },
    });
    expect(activeSum._sum.quantity).toBe(6);

    // Check remaining 4 kg is bookable by the losing traveller while 5 kg fails 409
    const losingToken = r1.status === 409 ? traveller1Token : traveller2Token;
    const tooHigh = await request(app)
      .post('/api/cart/reserve')
      .set('Authorization', `Bearer ${losingToken}`)
      .send({ items: [{ produceId, quantity: 5, pickupSlotId: slotId }] });
    expect(tooHigh.status).toBe(409);

    const exactRem = await request(app)
      .post('/api/cart/reserve')
      .set('Authorization', `Bearer ${losingToken}`)
      .send({ items: [{ produceId, quantity: 4, pickupSlotId: slotId }] });
    expect(exactRem.status).toBe(201);

    // Expire all active StockReservations for produceId and run sweeper
    await prisma.stockReservation.updateMany({
      where: { produceId, status: ReservationStatus.ACTIVE },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const sweepRes = await request(app)
      .post('/api/admin/reservations/sweep')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sweepRes.status).toBe(200);
    expect(sweepRes.body.data.expiredReservations).toBeGreaterThanOrEqual(2);

    // Full 10 kg is now bookable again!
    const afterSweepReserve = await request(app)
      .post('/api/cart/reserve')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ items: [{ produceId, quantity: 10, pickupSlotId: slotId }] });
    expect(afterSweepReserve.status).toBe(201);

    // Check out into a RESERVED order, expire order reservationExpiresAt, and let sweeper auto-cancel & restock
    const checkoutRes = await request(app)
      .post('/api/bookings/checkout')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ pickupSlotId: slotId });
    expect(checkoutRes.status).toBe(201);
    const expiredOrderId = checkoutRes.body.data.orders[0].id;
    createdOrderIds.push(expiredOrderId);
    createdBookingGroupIds.push(checkoutRes.body.data.bookingGroup.id);

    await prisma.order.update({
      where: { id: expiredOrderId },
      data: { reservationExpiresAt: new Date(Date.now() - 60_000) },
    });

    const sweepOrderRes = await request(app)
      .post('/api/admin/reservations/sweep')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sweepOrderRes.status).toBe(200);
    expect(sweepOrderRes.body.data.expiredOrders).toBeGreaterThanOrEqual(1);

    const cancelledOrder = await prisma.order.findUnique({ where: { id: expiredOrderId } });
    expect(cancelledOrder?.status).toBe(OrderStatus.CANCELLED);
    const restockedProduce = await prisma.produce.findUnique({ where: { id: produceId } });
    expect(restockedProduce?.quantity).toBe(10);
    const releasedSlot = await prisma.pickupSlot.findUnique({ where: { id: slotId } });
    expect(releasedSlot?.bookedCount).toBe(0);
  });

  it('3. completes Cart -> Checkout -> Pay & Escrow -> READY_FOR_PICKUP -> OTP & QR Handover -> Admin Escrow Release + Balance', async () => {
    const start = new Date(Date.now() + 6 * 3600_000);
    const end = new Date(start.getTime() + 2 * 3600_000);

    const prodRes = await request(app)
      .post('/api/produce')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        crop: 'Sapota',
        quantity: 20,
        unit: 'KG',
        harvestDate: '2026-12-20',
        location: 'Channapatna Highway',
        qualityGrade: 'Grade A',
        expectedPrice: 80,
        pickupPointName: 'Channapatna Stand B',
      });
    const produceId = prodRes.body.data.produce.id;
    createdProduceIds.push(produceId);

    const slotRes = await request(app)
      .post(`/api/produce/${produceId}/slots`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ slotStart: start.toISOString(), slotEnd: end.toISOString(), maxBookings: 5 });
    const slotId = slotRes.body.data.slots[0].id;

    // Order 1 (will complete via 6-digit OTP)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ produceId, quantity: 5, pickupSlotId: slotId });
    await request(app).post('/api/cart/reserve').set('Authorization', `Bearer ${traveller1Token}`);
    const ck1 = await request(app)
      .post('/api/bookings/checkout')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ pickupSlotId: slotId });
    expect(ck1.status).toBe(201);
    const order1Id = ck1.body.data.orders[0].id;
    createdOrderIds.push(order1Id);
    createdBookingGroupIds.push(ck1.body.data.bookingGroup.id);

    // Pay + Simulate + Lock Escrow -> auto-confirms RESERVED -> CONFIRMED
    const pmt1 = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ orderId: order1Id, idempotencyKey: `p3-pmt-${order1Id}` });
    expect(pmt1.status).toBe(201);
    const pmt1Id = pmt1.body.data.payment.id;

    await request(app)
      .post(`/api/payments/${pmt1Id}/simulate`)
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ success: true });

    const lock1 = await request(app)
      .post('/api/escrow/lock')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ paymentId: pmt1Id, idempotencyKey: `p3-lock-${pmt1Id}` });
    expect(lock1.status).toBe(201);

    // Farmer advances to READY_FOR_PICKUP (generates HandoverRecord)
    const readyRes = await request(app)
      .patch(`/api/orders/${order1Id}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'READY_FOR_PICKUP' });
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.data.order.status).toBe('READY_FOR_PICKUP');

    // Privacy: Farmer cannot read Traveller's plaintext handover pass
    const farmerPeek = await request(app)
      .get(`/api/orders/${order1Id}/handover`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(farmerPeek.status).toBe(403);

    // Raw status patch to PICKED_UP must be blocked
    const rawPickedUp = await request(app)
      .patch(`/api/orders/${order1Id}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'PICKED_UP' });
    expect(rawPickedUp.status).toBe(400);

    // Owning Traveller reads OTP pass
    const passRes = await request(app)
      .get(`/api/orders/${order1Id}/handover`)
      .set('Authorization', `Bearer ${traveller1Token}`);
    expect(passRes.status).toBe(200);
    const otp1 = passRes.body.data.handover.otp as string;
    expect(otp1).toMatch(/^\d{6}$/);

    // Wrong OTP increments attempts
    const badConfirm = await request(app)
      .post(`/api/orders/${order1Id}/handover/confirm`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ otp: '000000' });
    expect(badConfirm.status).toBe(400);

    // Valid OTP confirms PICKED_UP
    const goodConfirm = await request(app)
      .post(`/api/orders/${order1Id}/handover/confirm`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ otp: otp1, notes: 'Handed over at Channapatna Stand B' });
    expect(goodConfirm.status).toBe(200);
    expect(goodConfirm.body.data.order.status).toBe('PICKED_UP');

    // Admin releases escrow on PICKED_UP order
    const releaseRes = await request(app)
      .post('/api/escrow/release')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentId: pmt1Id, idempotencyKey: `p3-rel-${pmt1Id}` });
    expect(releaseRes.status).toBe(201);

    // Order 2 (verified via qrToken) — clear any leftover cart items from previous test cases first
    await request(app).delete('/api/cart').set('Authorization', `Bearer ${traveller2Token}`);
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${traveller2Token}`)
      .send({ produceId, quantity: 3, pickupSlotId: slotId });
    const ck2 = await request(app)
      .post('/api/bookings/checkout')
      .set('Authorization', `Bearer ${traveller2Token}`)
      .send({ pickupSlotId: slotId });
    expect(ck2.status).toBe(201);
    const order2Id = ck2.body.data.orders[0].id;
    createdOrderIds.push(order2Id);
    createdBookingGroupIds.push(ck2.body.data.bookingGroup.id);

    await request(app)
      .patch(`/api/orders/${order2Id}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'CONFIRMED' });
    await request(app)
      .patch(`/api/orders/${order2Id}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'READY_FOR_PICKUP' });

    const pass2 = await request(app)
      .get(`/api/orders/${order2Id}/handover`)
      .set('Authorization', `Bearer ${traveller2Token}`);
    const qrConfirm = await request(app)
      .post(`/api/orders/${order2Id}/handover/confirm`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ qrToken: pass2.body.data.handover.qrToken });
    expect(qrConfirm.status).toBe(200);
    expect(qrConfirm.body.data.order.status).toBe('PICKED_UP');

    // Reconciliation remains 100% balanced across DELIVERED + PICKED_UP orders
    const reconRes = await request(app)
      .post('/api/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.report.balanced).toBe(true);
  });

  it('4. enforces free cancellation (> 2h) and NO_SHOW policy after pickupWindowEnd', async () => {
    const start = new Date(Date.now() + 8 * 3600_000);
    const end = new Date(start.getTime() + 2 * 3600_000);

    const prodRes = await request(app)
      .post('/api/produce')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        crop: 'Jackfruit',
        quantity: 12,
        unit: 'KG',
        harvestDate: '2026-12-20',
        location: 'Ramanagara',
        qualityGrade: 'Grade A',
        expectedPrice: 70,
      });
    const produceId = prodRes.body.data.produce.id;
    createdProduceIds.push(produceId);

    const slotRes = await request(app)
      .post(`/api/produce/${produceId}/slots`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ slotStart: start.toISOString(), slotEnd: end.toISOString(), maxBookings: 5 });
    const slotId = slotRes.body.data.slots[0].id;

    // 1. Free Cancellation (> 2h before pickupWindowStart)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ produceId, quantity: 4, pickupSlotId: slotId });
    const ck1 = await request(app)
      .post('/api/bookings/checkout')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ pickupSlotId: slotId });
    const cancelOrdId = ck1.body.data.orders[0].id;
    createdOrderIds.push(cancelOrdId);
    createdBookingGroupIds.push(ck1.body.data.bookingGroup.id);

    const pmtCancel = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ orderId: cancelOrdId, idempotencyKey: `p3-cancel-pmt-${cancelOrdId}` });
    const pmtCancelId = pmtCancel.body.data.payment.id;
    await request(app)
      .post(`/api/payments/${pmtCancelId}/simulate`)
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ success: true });
    await request(app)
      .post('/api/escrow/lock')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ paymentId: pmtCancelId, idempotencyKey: `p3-cancel-lock-${pmtCancelId}` });

    const cancelRes = await request(app)
      .patch(`/api/orders/${cancelOrdId}/status`)
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ status: 'CANCELLED' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.order.cancellationFeePaise).toBe(0);

    const restocked = await prisma.produce.findUnique({ where: { id: produceId } });
    expect(restocked?.quantity).toBe(12);

    // 2. NO_SHOW blocked before pickupWindowEnd for Farmer, allowed after pickupWindowEnd (or Admin force)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ produceId, quantity: 5, pickupSlotId: slotId });
    const ck2 = await request(app)
      .post('/api/bookings/checkout')
      .set('Authorization', `Bearer ${traveller1Token}`)
      .send({ pickupSlotId: slotId });
    const noShowOrdId = ck2.body.data.orders[0].id;
    createdOrderIds.push(noShowOrdId);
    createdBookingGroupIds.push(ck2.body.data.bookingGroup.id);

    await request(app)
      .patch(`/api/orders/${noShowOrdId}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'CONFIRMED' });
    await request(app)
      .patch(`/api/orders/${noShowOrdId}/status`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ status: 'READY_FOR_PICKUP' });

    const earlyNoShow = await request(app)
      .post(`/api/orders/${noShowOrdId}/no-show`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ reason: 'Too early check' });
    expect(earlyNoShow.status).toBe(400);

    // Simulate window closed
    await prisma.order.update({
      where: { id: noShowOrdId },
      data: { pickupWindowEnd: new Date(Date.now() - 60_000) },
    });

    const validNoShow = await request(app)
      .post(`/api/orders/${noShowOrdId}/no-show`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ reason: 'Traveller did not arrive within pickup slot' });
    expect(validNoShow.status).toBe(200);
    expect(validNoShow.body.data.order.status).toBe('NO_SHOW');

    const noShowAudit = await prisma.auditLog.findFirst({
      where: { actorId: farmerId, action: AuditAction.ORDER_NO_SHOW, entityId: noShowOrdId },
    });
    expect(noShowAudit).not.toBeNull();
  });
});
