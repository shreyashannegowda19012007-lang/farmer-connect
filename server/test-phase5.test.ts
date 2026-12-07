import http from 'http';
import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { io as ioClient, Socket } from 'socket.io-client';
import { AuditAction, OrderStatus, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, resetRedisTestCounters } from './src/infra/redis';
import { closeSocketServer, initSocketServer } from './src/infra/socket';
import { notificationsService } from './src/modules/notifications/notifications.service';

describe('Phase 5: Socket.IO Chat, Masked Call, Multi-Channel Notifications, Reviews, Disputes, Payout Holds & Ops v2', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdDisputeIds: string[] = [];
  const createdTicketIds: string[] = [];
  const createdReportIds: string[] = [];
  const createdReconIds: string[] = [];

  let httpServer: http.Server;
  let socketBaseUrl: string;

  let adminId: string;
  let adminToken: string;
  let farmerId: string;
  let farmerToken: string;
  let buyerId: string;
  let buyerToken: string;
  let outsiderId: string;
  let outsiderToken: string;
  let prodId: string;

  const signToken = (id: string, role: Role) =>
    jwt.sign({ userId: id, role }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '1h' });

  const connectSocket = (token?: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const client = ioClient(socketBaseUrl, {
        auth: token ? { token } : undefined,
        transports: ['websocket'],
        reconnection: false,
      });
      client.once('connect', () => resolve(client));
      client.once('connect_error', err => {
        client.disconnect();
        reject(err);
      });
    });

  beforeAll(async () => {
    await resetRedisTestCounters('masked-call:');

    httpServer = http.createServer(app);
    initSocketServer(httpServer);
    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test HTTP server');
    socketBaseUrl = `http://127.0.0.1:${addr.port}`;

    const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const admin = await prisma.user.create({
      data: {
        email: `p5-admin-${suffix}@test.com`,
        phone: `+919111${String(Date.now()).slice(-6)}`,
        name: 'Phase5 Ops Admin',
        role: Role.ADMIN,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    adminId = admin.id;
    adminToken = signToken(admin.id, Role.ADMIN);

    const farmer = await prisma.user.create({
      data: {
        email: `p5-farmer-${suffix}@test.com`,
        phone: `+919222${String(Date.now()).slice(-6)}`,
        phoneVerified: true,
        name: 'Phase5 Grower',
        location: 'Channapatna, Karnataka',
        role: Role.FARMER,
        verificationStatus: VerificationStatus.VERIFIED,
        farmerProfile: {
          create: {
            displayName: 'Phase5 Orchards',
            preferredLanguage: 'kn',
            village: 'Kengal',
            district: 'Ramanagara',
            state: 'Karnataka',
            pincode: '562160',
            razorpayLinkedAccountId: `acc_p5_${suffix.slice(0, 8)}`,
            payoutsEnabled: true,
          },
        },
      },
    });
    farmerId = farmer.id;
    farmerToken = signToken(farmer.id, Role.FARMER);

    const buyer = await prisma.user.create({
      data: {
        email: `p5-buyer-${suffix}@test.com`,
        phone: `+919333${String(Date.now()).slice(-6)}`,
        phoneVerified: true,
        name: 'Phase5 Buyer',
        location: 'Bengaluru, Karnataka',
        role: Role.BUYER,
      },
    });
    buyerId = buyer.id;
    buyerToken = signToken(buyer.id, Role.BUYER);

    const outsider = await prisma.user.create({
      data: {
        email: `p5-outsider-${suffix}@test.com`,
        phone: `+919444${String(Date.now()).slice(-6)}`,
        name: 'Phase5 Intruder',
        role: Role.BUYER,
      },
    });
    outsiderId = outsider.id;
    outsiderToken = signToken(outsider.id, Role.BUYER);

    createdUserIds.push(adminId, farmerId, buyerId, outsiderId);

    const produce = await prisma.produce.create({
      data: {
        supplierId: farmerId,
        crop: 'Sapota',
        quantity: 200,
        unit: 'KG',
        qualityGrade: 'Grade A',
        expectedPrice: 60,
        location: 'Ramanagara',
        harvestDate: new Date(),
        status: 'AVAILABLE',
      },
    });
    prodId = produce.id;
    createdProduceIds.push(prodId);
  });

  afterAll(async () => {
    await prisma.notificationLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.deviceToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    if (createdReportIds.length) {
      await prisma.abuseReport.deleteMany({ where: { id: { in: createdReportIds } } });
    }
    if (createdTicketIds.length) {
      await prisma.supportMessage.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.supportTicket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
    if (createdDisputeIds.length) {
      await prisma.disputeTimelineEvent.deleteMany({ where: { disputeId: { in: createdDisputeIds } } });
      await prisma.dispute.deleteMany({ where: { id: { in: createdDisputeIds } } });
    }
    if (createdOrderIds.length) {
      await prisma.review.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.maskedCallSession.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderChatRoom.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.gstInvoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.refund.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.farmerPayout.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdProduceIds.length) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdReconIds.length) {
      await prisma.reconciliationRun.deleteMany({ where: { id: { in: createdReconIds } } });
    }
    if (createdUserIds.length) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.farmerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('masked-call:');
    await closeSocketServer();
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
  });

  it('1. enforces Socket.IO JWT auth & room isolation, strips counterparty PII, masks contact info in chat, enforces 48h auto-close & masked call rate limits', async () => {
    const order = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId,
        supplierId: farmerId,
        agreedQuantity: 10,
        agreedPrice: 60,
        status: OrderStatus.CONFIRMED,
      },
    });
    createdOrderIds.push(order.id);

    // Order detail endpoint must NOT expose counterparty email or phone
    const orderDetailRes = await request(app)
      .get(`/api/orders/${order.id}`)
      .set('Authorization', `Bearer ${buyerToken}`);
    expect(orderDetailRes.status).toBe(200);
    expect(orderDetailRes.body.data.order.supplier.email).toBeUndefined();
    expect(orderDetailRes.body.data.order.supplier.phone).toBeUndefined();

    // Unauthenticated socket handshake rejected
    await expect(connectSocket(undefined)).rejects.toThrow(/UNAUTHORIZED/);

    const buyerSock = await connectSocket(buyerToken);
    const farmerSock = await connectSocket(farmerToken);
    const outsiderSock = await connectSocket(outsiderToken);

    try {
      // Outsider blocked from joining participant room
      const outsiderJoin = await new Promise<{ ok: boolean; error?: string }>(resolve => {
        outsiderSock.emit('join_order_room', { orderId: order.id }, (ack: any) => resolve(ack));
      });
      expect(outsiderJoin.ok).toBe(false);
      expect(outsiderJoin.error).toBe('FORBIDDEN');

      // Outsider blocked from REST chat
      const outsiderRest = await request(app)
        .get(`/api/orders/${order.id}/chat`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect(outsiderRest.status).toBe(403);

      // Buyer & Farmer join room
      const [bJoin, fJoin] = await Promise.all([
        new Promise<{ ok: boolean; error?: string }>(res => buyerSock.emit('join_order_room', { orderId: order.id }, res)),
        new Promise<{ ok: boolean; error?: string }>(res => farmerSock.emit('join_order_room', { orderId: order.id }, res)),
      ]);
      expect(bJoin, JSON.stringify(bJoin)).toMatchObject({ ok: true });
      expect(fJoin, JSON.stringify(fJoin)).toMatchObject({ ok: true });

      // Farmer listens for realtime broadcast while Buyer posts phone + email
      const receivedPromise = new Promise<any>(resolve => {
        farmerSock.once('new_message', payload => resolve(payload));
      });

      const sendRes = await request(app)
        .post(`/api/orders/${order.id}/chat/messages`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          body: 'Deliver 10 kg crates before 2026-12-08, reach me at +91 98765-43210 or direct.buy@example.com',
        });

      expect(sendRes.status).toBe(201);
      expect(sendRes.body.data.redacted).toBe(true);
      expect(sendRes.body.data.message.originalRedacted).toBe(true);
      expect(sendRes.body.data.message.body).toContain('10 kg');
      expect(sendRes.body.data.message.body).toContain('2026-12-08');
      expect(sendRes.body.data.message.body).not.toContain('98765');
      expect(sendRes.body.data.message.body).not.toContain('direct.buy@example.com');
      expect(sendRes.body.data.message.body).toContain('[contact hidden for privacy]');

      const broadcasted = await receivedPromise;
      expect(broadcasted.orderId).toBe(order.id);
      expect(broadcasted.message.body).toContain('[contact hidden for privacy]');

      // Verify CHAT_MESSAGE_FLAGGED audit record written without raw leaked phone
      const flaggedAudit = await prisma.auditLog.findFirst({
        where: { action: AuditAction.CHAT_MESSAGE_FLAGGED, entityId: sendRes.body.data.message.id },
      });
      expect(flaggedAudit).toBeTruthy();

      // Masked calling works & never returns raw phone numbers, rate limited after 5 calls/hr
      for (let i = 1; i <= 5; i++) {
        const callRes = await request(app)
          .post(`/api/orders/${order.id}/masked-call`)
          .set('Authorization', `Bearer ${buyerToken}`);
        expect(callRes.status).toBe(201);
        expect(callRes.body.data.call.virtualNumber).toMatch(/^\+91-/);
        expect(JSON.stringify(callRes.body)).not.toContain('9222');
      }
      const rateLimitedCall = await request(app)
        .post(`/api/orders/${order.id}/masked-call`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(rateLimitedCall.status).toBe(429);

      // Simulate order DELIVERED > 48 hours ago -> room auto-closes to read-only
      await prisma.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.DELIVERED },
      });
      await prisma.orderEvent.create({
        data: {
          orderId: order.id,
          status: OrderStatus.DELIVERED,
          description: 'Old delivery',
          createdAt: new Date(Date.now() - 50 * 3600 * 1000),
        },
      });
      const afterCloseSend = await request(app)
        .post(`/api/orders/${order.id}/chat/messages`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ body: 'Hello after 48h?' });
      expect(afterCloseSend.status).toBe(403);
      expect(afterCloseSend.body.code).toBe('CHAT_ROOM_CLOSED');

      // Read history remains allowed after closure
      const readAfterClose = await request(app)
        .get(`/api/orders/${order.id}/chat`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(readAfterClose.status).toBe(200);
      expect(readAfterClose.body.data.room.status).toBe('CLOSED');
    } finally {
      buyerSock.disconnect();
      farmerSock.disconnect();
      outsiderSock.disconnect();
    }
  });

  it('2. dispatches localized multi-channel notifications with farmer SMS fallback, tracks read state, and updates preferences/devices', async () => {
    // Farmer has preferredLanguage='kn' and no FCM devices yet -> triggers IN_APP + SMS fallback + WHATSAPP
    await notificationsService.dispatchNotification({
      type: 'ORDER_CREATED',
      recipientId: farmerId,
      message: '',
    });

    const allFarmerLogs = await request(app)
      .get('/api/notifications/mine?channel=ALL')
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(allFarmerLogs.status).toBe(200);
    const channels = allFarmerLogs.body.data.notifications.map((n: any) => n.channel);
    expect(channels).toContain('IN_APP');
    expect(channels).toContain('SMS');
    expect(channels).toContain('WHATSAPP');
    expect(allFarmerLogs.body.data.notifications[0].title).toBe('ಹೊಸ ಆರ್ಡರ್ ಬಂದಿದೆ');

    // Register FCM token and update preferences (opt-out WhatsApp)
    const devRes = await request(app)
      .post('/api/notifications/devices')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ platform: 'ANDROID', fcmToken: `fcm-device-tok-${Date.now()}` });
    expect(devRes.status).toBe(201);

    const prefRes = await request(app)
      .put('/api/notifications/preferences')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ pushEnabled: true, whatsappEnabled: false, smsEnabled: true, emailEnabled: true });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.preferences.whatsappEnabled).toBe(false);

    // Mark all read
    const readAllRes = await request(app)
      .post('/api/notifications/read-all')
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(readAllRes.status).toBe(200);

    const inboxAfterRead = await request(app)
      .get('/api/notifications/mine?unreadOnly=true')
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(inboxAfterRead.body.data.unreadCount).toBe(0);
  });

  it('3. enforces verified single-review-per-order rules, recomputes aggregates on submission & Admin moderation, and logs AbuseReports', async () => {
    const incompleteOrder = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId,
        supplierId: farmerId,
        agreedQuantity: 5,
        agreedPrice: 60,
        status: OrderStatus.CONFIRMED,
      },
    });
    const completedOrder = await prisma.order.create({
      data: {
        produceId: prodId,
        buyerId,
        supplierId: farmerId,
        agreedQuantity: 8,
        agreedPrice: 60,
        status: OrderStatus.DELIVERED,
      },
    });
    createdOrderIds.push(incompleteOrder.id, completedOrder.id);

    // Cannot review incomplete order (409)
    const earlyRev = await request(app)
      .post(`/api/orders/${incompleteOrder.id}/reviews`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ rating: 5, comment: 'Too early' });
    expect(earlyRev.status).toBe(409);

    // Non-participant blocked (403)
    const strangerRev = await request(app)
      .post(`/api/orders/${completedOrder.id}/reviews`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ rating: 1 });
    expect(strangerRev.status).toBe(403);

    // Valid review -> updates farmer aggregate
    const createRev = await request(app)
      .post(`/api/orders/${completedOrder.id}/reviews`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ rating: 4, comment: 'Sweet sapotas packaged cleanly', tags: ['fresh', 'packed_well'] });
    expect(createRev.status).toBe(201);
    const reviewId = createRev.body.data.review.id;
    expect(createRev.body.data.aggregate.averageRating).toBe(4);
    expect(createRev.body.data.aggregate.ratingCount).toBe(1);

    // Duplicate review blocked (409)
    const dupRev = await request(app)
      .post(`/api/orders/${completedOrder.id}/reviews`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ rating: 5 });
    expect(dupRev.status).toBe(409);

    // User creates AbuseReport against the review
    const reportRes = await request(app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        reviewId,
        reportedUserId: buyerId,
        category: 'OFFENSIVE_CONTENT',
        details: 'Flagging suspicious claim for moderation review.',
      });
    expect(reportRes.status).toBe(201);
    createdReportIds.push(reportRes.body.data.report.id);

    // Admin hides review -> recomputes farmer ratingCount -> 0
    const modRes = await request(app)
      .patch(`/api/admin/reviews/${reviewId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isHidden: true });
    expect(modRes.status).toBe(200);
    expect(modRes.body.data.aggregate.ratingCount).toBe(0);
    expect(modRes.body.data.aggregate.averageRating).toBe(0);

    const publicSummary = await request(app).get(`/api/users/${farmerId}/reviews`);
    expect(publicSummary.status).toBe(200);
    expect(publicSummary.body.data.reviews).toHaveLength(0);
  });

  it('4. holds scheduled FarmerPayout on dispute open, blocks premature payout approval, settles partial & full dispute refunds with Reconciliation MATCHED (discrepancyPaise=0)', async () => {
    const prepareDeliveredLockedOrder = async (qty: number, price: number) => {
      const ord = await prisma.order.create({
        data: {
          produceId: prodId,
          buyerId,
          supplierId: farmerId,
          agreedQuantity: qty,
          agreedPrice: price,
          status: OrderStatus.IN_TRANSIT,
        },
      });
      createdOrderIds.push(ord.id);

      const pmtRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ orderId: ord.id, idempotencyKey: `p5-pmt-${ord.id}` });
      expect(pmtRes.status).toBe(201);
      const pmtId = pmtRes.body.data.payment.id;

      await request(app)
        .post(`/api/payments/${pmtId}/simulate`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ success: true });

      await request(app)
        .post('/api/escrow/lock')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ paymentId: pmtId, idempotencyKey: `p5-lock-${ord.id}` });

      await request(app)
        .patch(`/api/orders/${ord.id}/status`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ status: 'DELIVERED' });

      return { ord, pmtId };
    };

    // Case A: Open dispute BEFORE escrow/release -> release creates FarmerPayout directly ON_HOLD
    // Premature /approve is blocked, then RESOLVED_REFUND_PARTIAL refunds 40,000 paise and settles 60,000 remainder
    const caseA = await prepareDeliveredLockedOrder(10, 100);
    const openDisputeA = await request(app)
      .post(`/api/orders/${caseA.ord.id}/disputes`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        reason: 'QUALITY_MISMATCH',
        description: '40% of Sapota boxes were over-ripe on arrival.',
        requestedRefundPaise: 40000,
      });
    expect(openDisputeA.status).toBe(201);
    const disputeAId = openDisputeA.body.data.dispute.id;
    createdDisputeIds.push(disputeAId);

    const relA = await request(app)
      .post('/api/escrow/release')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentId: caseA.pmtId, idempotencyKey: `p5-rel-${caseA.ord.id}` });
    expect(relA.status).toBe(201);

    const heldPayoutA = await prisma.farmerPayout.findUnique({ where: { orderId: caseA.ord.id } });
    expect(heldPayoutA?.status).toBe('ON_HOLD');

    // Premature admin payout approval MUST be blocked (409 PAYOUT_HELD_BY_DISPUTE)
    const prematureApprove = await request(app)
      .post(`/api/admin/payouts/${heldPayoutA!.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ executeNow: true });
    expect(prematureApprove.status).toBe(409);
    expect(prematureApprove.body.code).toBe('PAYOUT_HELD_BY_DISPUTE');

    // Internal note hidden from buyer
    await request(app)
      .post(`/api/admin/disputes/${disputeAId}/notes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ note: 'SECRET_OPS_CHECK_DO_NOT_LEAK', isInternal: true });

    const buyerViewA = await request(app)
      .get(`/api/disputes/${disputeAId}`)
      .set('Authorization', `Bearer ${buyerToken}`);
    expect(JSON.stringify(buyerViewA.body)).not.toContain('SECRET_OPS_CHECK_DO_NOT_LEAK');

    // Admin resolves A as RESOLVED_REFUND_PARTIAL (40,000 paise refund + release remaining 60,000 gross payout!)
    const resolveARes = await request(app)
      .post(`/api/admin/disputes/${disputeAId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        resolution: 'RESOLVED_REFUND_PARTIAL',
        refundAmountPaise: 40000,
        resolutionNotes: 'Verified bruising photos; approved 40% buyer refund and released remainder.',
        releasePayoutNow: true,
      });
    expect(resolveARes.status).toBe(200);
    expect(resolveARes.body.data.dispute.status).toBe('RESOLVED_REFUND_PARTIAL');
    expect(resolveARes.body.data.dispute.resolvedRefundPaise).toBe(40000);

    const adjustedPayoutA = await prisma.farmerPayout.findUnique({ where: { id: heldPayoutA!.id } });
    expect(adjustedPayoutA?.grossAmountPaise).toBe(60000);
    expect(adjustedPayoutA?.status).toBe('TRANSFERRED');

    // Case B: Scheduled payout already exists before BullMQ transfer executes -> opening Dispute auto-holds SCHEDULED -> ON_HOLD -> RESOLVED_REFUND_FULL reverses payout
    const caseB = await prepareDeliveredLockedOrder(5, 100);
    const relB = await request(app)
      .post('/api/escrow/release')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentId: caseB.pmtId, idempotencyKey: `p5-rel-${caseB.ord.id}` });
    expect(relB.status).toBe(201);

    const payoutBPre = await prisma.farmerPayout.update({
      where: { orderId: caseB.ord.id },
      data: { status: 'SCHEDULED', providerTransferId: null, transferredAt: null },
    });

    const openDisputeB = await request(app)
      .post(`/api/orders/${caseB.ord.id}/disputes`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        reason: 'DAMAGED_PRODUCE',
        description: 'Entire shipment spoiled due to missed cold dispatch.',
      });
    expect(openDisputeB.status).toBe(201);
    const disputeBId = openDisputeB.body.data.dispute.id;
    createdDisputeIds.push(disputeBId);

    const heldPayoutB = await prisma.farmerPayout.findUnique({ where: { id: payoutBPre.id } });
    expect(heldPayoutB?.status).toBe('ON_HOLD');

    const resolveBRes = await request(app)
      .post(`/api/admin/disputes/${disputeBId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        resolution: 'RESOLVED_REFUND_FULL',
        resolutionNotes: 'Full quality spoilage confirmed; full refund and payout reversal executed.',
      });
    expect(resolveBRes.status).toBe(200);
    const payoutB = await prisma.farmerPayout.findUnique({ where: { id: payoutBPre.id } });
    expect(payoutB?.status).toBe('REVERSED');

    // Daily Reconciliation MUST achieve MATCHED with discrepancyPaise === 0 across both cases!
    const reconRes = await request(app)
      .post('/api/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.report.status).toBe('MATCHED');
    expect(reconRes.body.data.report.discrepancyPaise).toBe(0);
    expect(reconRes.body.data.report.balanced).toBe(true);
    if (reconRes.body.data.report.runId) createdReconIds.push(reconRes.body.data.report.runId);
  });

  it('5. manages Support Tickets cleanly and enforces Admin Ops v2 user suspension lockout across JWT, Socket.IO & reactivation', async () => {
    const ticketCreate = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        subject: 'Need GST invoice copy clarification',
        category: 'PAYMENTS_ESCROW',
        priority: 'HIGH',
        body: 'Can support verify GST breakdown on our Sapota order?',
      });
    expect(ticketCreate.status).toBe(201);
    const ticketId = ticketCreate.body.data.ticket.id;
    createdTicketIds.push(ticketId);
    expect(ticketCreate.body.data.ticket.ticketCode).toMatch(/^SUP-\d{4}-\d{5}$/);

    // Admin adds internal staff note + public reply
    await request(app)
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: 'INTERNAL_SLA_NOTE', isInternalNote: true });
    await request(app)
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ body: 'GST receipt PDF is available under Invoices & Payouts.', isInternalNote: false });

    const buyerTicketRead = await request(app)
      .get(`/api/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${buyerToken}`);
    expect(buyerTicketRead.status).toBe(200);
    expect(JSON.stringify(buyerTicketRead.body)).not.toContain('INTERNAL_SLA_NOTE');

    // Operations overview returns live DB counters
    const opsOverview = await request(app)
      .get('/api/admin/ops/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(opsOverview.status).toBe(200);
    expect(typeof opsOverview.body.data.overview.openSupportTicketsCount).toBe('number');

    // Suspend outsider -> immediate JWT 403 ACCOUNT_SUSPENDED & Socket.IO rejection
    const suspendRes = await request(app)
      .patch(`/api/admin/users/${outsiderId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Repeated fraudulent dispute abuse' });
    expect(suspendRes.status).toBe(200);

    const lockedApi = await request(app)
      .get('/api/support/tickets/mine')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(lockedApi.status).toBe(403);
    expect(lockedApi.body.code).toBe('ACCOUNT_SUSPENDED');

    await expect(connectSocket(outsiderToken)).rejects.toThrow(/ACCOUNT_SUSPENDED/);

    // Reactivate outsider -> access restored immediately
    const reactivateRes = await request(app)
      .patch(`/api/admin/users/${outsiderId}/reactivate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reactivateRes.status).toBe(200);

    const restoredApi = await request(app)
      .get('/api/support/tickets/mine')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(restoredApi.status).toBe(200);
  });
});
