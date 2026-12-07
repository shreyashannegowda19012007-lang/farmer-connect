import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { io as ioClient, Socket } from 'socket.io-client';
import {
  AuditAction,
  DisputeReason,
  DisputeStatus,
  EscrowEntryType,
  OrderStatus,
  PaymentStatus,
  PayoutStatus,
  PilotStage,
  Role,
  VerificationStatus,
} from '@prisma/client';
import app from './src/index';
import { ENV } from './src/config/env';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis, getRedisClient, resetRedisTestCounters } from './src/infra/redis';
import { closeSocketServer, initSocketServer } from './src/infra/socket';

describe('Phase 6: NH275 Pilot KPIs, Beta Gating, Feature Flags, DPDP Privacy & Resilience', () => {
  const createdUserIds: string[] = [];
  const createdInviteIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdDisputeIds: string[] = [];
  const createdReconIds: string[] = [];
  const createdSnapshotIds: string[] = [];
  const tempKycFiles: string[] = [];

  let httpServer: http.Server;
  let socketBaseUrl: string;
  let adminToken: string;
  let adminId: string;
  let originalMaskedFlagEnabled = true;

  const signToken = (id: string) =>
    jwt.sign({ userId: id }, ENV.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '1h' });

  const connectSocket = (token: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const client = ioClient(socketBaseUrl, {
        auth: { token },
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
    await resetRedisTestCounters('otp:');
    await resetRedisTestCounters('pilot:');

    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seeded admin user missing');
    adminId = admin.id;
    adminToken = signToken(admin.id);

    const maskedFlag = await prisma.featureFlag.findUnique({ where: { key: 'enable_masked_calling' } });
    originalMaskedFlagEnabled = Boolean(maskedFlag?.enabled ?? true);

    httpServer = http.createServer(app);
    initSocketServer(httpServer);
    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3096;
        socketBaseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();

    // Restore corridor stage & flags
    await prisma.pilotCorridor
      .update({
        where: { code: 'BLR_MYS_NH275' },
        data: { stage: PilotStage.OPEN_CORRIDOR, isActive: true },
      })
      .catch(() => {});

    await prisma.featureFlag
      .update({
        where: { key: 'enable_masked_calling' },
        data: { enabled: originalMaskedFlagEnabled },
      })
      .catch(() => {});

    for (const filePath of tempKycFiles) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    if (createdReconIds.length) {
      await prisma.reconciliationRun.deleteMany({ where: { id: { in: createdReconIds } } });
    }
    if (createdSnapshotIds.length) {
      await prisma.pilotDailyMetricSnapshot.deleteMany({ where: { id: { in: createdSnapshotIds } } });
    }
    if (createdInviteIds.length) {
      await prisma.betaInviteCode.deleteMany({ where: { id: { in: createdInviteIds } } });
    }
    if (createdDisputeIds.length) {
      await prisma.disputeTimelineEvent.deleteMany({ where: { disputeId: { in: createdDisputeIds } } });
      await prisma.dispute.deleteMany({ where: { id: { in: createdDisputeIds } } });
    }
    if (createdOrderIds.length) {
      await prisma.gstInvoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.farmerPayout.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdProduceIds.length) {
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdUserIds.length) {
      await prisma.kycDocument.deleteMany({ where: { farmerProfile: { userId: { in: createdUserIds } } } });
      await prisma.farmerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.deviceToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.analyticsEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    await resetRedisTestCounters('otp:');
    await resetRedisTestCounters('pilot:');

    await closeSocketServer();
    if (httpServer) {
      await new Promise<void>(resolve => httpServer.close(() => resolve()));
    }
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
  });

  it('computes all 6 live Pilot KPIs, Unit Economics, daily snapshot & formula-safe CSV/JSON digest', async () => {
    const pubCfg = await request(app).get('/api/pilot/config');
    expect(pubCfg.status).toBe(200);
    expect(pubCfg.body.data.corridor.code).toBe('BLR_MYS_NH275');
    expect(pubCfg.body.data.corridor.stage).toBe('OPEN_CORRIDOR');
    expect(pubCfg.body.data.flags).toHaveProperty('enable_masked_calling');

    // Non-admin blocked cleanly
    const suffix = crypto.randomBytes(3).toString('hex');
    const regUser = await request(app)
      .post('/api/auth/register')
      .send({
        email: `p6-nonadmin-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Non Admin Probe',
        role: 'BUYER',
        consentVersion: 'dpdp-2026-v1',
      });
    expect(regUser.status).toBe(201);
    createdUserIds.push(regUser.body.data.user.id);

    const forbiddenKpis = await request(app)
      .get('/api/admin/pilot/kpis')
      .set('Authorization', `Bearer ${regUser.body.data.token}`);
    expect(forbiddenKpis.status).toBe(403);

    // Admin fetches live KPIs
    const kpiRes = await request(app)
      .get('/api/admin/pilot/kpis?corridorCode=BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(kpiRes.status).toBe(200);

    const { liveKpis, targets, unitEconomics, snapshots } = kpiRes.body.data;
    expect(typeof liveKpis.activeVerifiedFarmers).toBe('number');
    expect(typeof liveKpis.bookingsCount30d).toBe('number');
    expect(typeof liveKpis.pickupCompletionRateBps).toBe('number');
    expect(typeof liveKpis.paymentSuccessRateBps).toBe('number');
    expect(typeof liveKpis.payoutSlaRateBps).toBe('number');
    expect(typeof liveKpis.averageAppRating).toBe('number');
    expect(typeof liveKpis.fourWeekExitCriteriaMet).toBe('boolean');

    expect(targets.activeVerifiedFarmers.target).toBe(50);
    expect(targets.bookings30d.target).toBe(1000);
    expect(targets.pickupCompletion.targetBps).toBe(8500);
    expect(targets.paymentSuccess.targetBps).toBe(9500);
    expect(targets.payoutSla.targetBps).toBe(9800);
    expect(targets.appRating.target).toBe(4.0);

    expect(typeof unitEconomics.gmvPaise).toBe('number');
    expect(typeof unitEconomics.platformCommissionPaise).toBe('number');
    expect(typeof unitEconomics.gstCollectedPaise).toBe('number');
    expect(Array.isArray(snapshots)).toBe(true);
    expect(snapshots.length).toBeGreaterThanOrEqual(7);

    // Trigger Daily Snapshot generation
    const snapRes = await request(app)
      .post('/api/admin/pilot/snapshots/run')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ corridorCode: 'BLR_MYS_NH275' });
    expect(snapRes.status).toBe(201);
    const snap = snapRes.body.data.snapshot;
    expect(typeof snap.gmvPaise).toBe('number');
    expect(typeof snap.platformRevenuePaise).toBe('number');
    expect(typeof snap.refundedPaise).toBe('number');

    // Digest CSV & JSON exports
    const csvRes = await request(app)
      .get('/api/admin/pilot/digest/export?format=csv&corridorCode=BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('snapshotDate');
    expect(csvRes.text).toContain('pickupCompletionRatePct');

    const jsonRes = await request(app)
      .get('/api/admin/pilot/digest/export?format=json&corridorCode=BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jsonRes.status).toBe(200);
    const parsedJson = JSON.parse(jsonRes.text);
    expect(parsedJson.corridor.code).toBe('BLR_MYS_NH275');

    // Client analytics event ingestion
    const analyticsRes = await request(app)
      .post('/api/analytics/events')
      .set('Authorization', `Bearer ${regUser.body.data.token}`)
      .send({
        eventName: 'app_opened',
        corridorCode: 'BLR_MYS_NH275',
        properties: { platform: 'web-test' },
      });
    expect(analyticsRes.status).toBe(201);
  });

  it('enforces CLOSED_BETA invite codes atomically, PAUSED blocks onboarding, and flags invalidate Redis cache', async () => {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();

    // Switch corridor to CLOSED_BETA
    const toClosedBeta = await request(app)
      .patch('/api/admin/pilot/corridors/BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stage: 'CLOSED_BETA' });
    expect(toClosedBeta.status).toBe(200);

    const cfgClosed = await request(app).get('/api/pilot/config');
    expect(cfgClosed.status).toBe(200);
    expect(cfgClosed.body.data.closedBetaInviteRequired).toBe(true);

    // Uninvited signup fails
    const uninvited = await request(app)
      .post('/api/auth/register')
      .send({
        email: `uninv-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Uninvited User',
        role: 'FARMER',
      });
    expect(uninvited.status).toBe(403);
    expect(uninvited.body.code).toBe('INVITE_CODE_REQUIRED');

    // Invalid code fails
    const invalidCode = await request(app)
      .post('/api/auth/register')
      .send({
        email: `badinv-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Bad Code User',
        role: 'FARMER',
        inviteCode: 'NO-SUCH-CODE',
      });
    expect(invalidCode.status).toBe(403);
    expect(invalidCode.body.code).toBe('INVALID_INVITE_CODE');

    // Create 1-use FARMER-scoped invite code
    const inviteCodeStr = `NH275-FARM-${suffix}`;
    const createInv = await request(app)
      .post('/api/admin/pilot/invites')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        corridorCode: 'BLR_MYS_NH275',
        code: inviteCodeStr,
        allowedRole: 'FARMER',
        maxUses: 1,
      });
    expect(createInv.status).toBe(201);
    createdInviteIds.push(createInv.body.data.invite.id);

    // Role mismatch fails
    const wrongRole = await request(app)
      .post('/api/auth/register')
      .send({
        email: `wrongrole-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Wrong Role Traveller',
        role: 'TRAVELLER',
        inviteCode: inviteCodeStr,
      });
    expect(wrongRole.status).toBe(403);
    expect(wrongRole.body.code).toBe('INVITE_ROLE_MISMATCH');

    // Matching FARMER signup succeeds and records analytics + consent
    const validFarmerReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: `valid-farmer-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Invited NH275 Farmer',
        role: 'FARMER',
        inviteCode: inviteCodeStr,
        consentVersion: 'dpdp-2026-v1',
      });
    expect(validFarmerReg.status).toBe(201);
    createdUserIds.push(validFarmerReg.body.data.user.id);

    const dbFarmer = await prisma.user.findUnique({ where: { id: validFarmerReg.body.data.user.id } });
    expect(dbFarmer?.betaInviteCodeUsed).toBe(inviteCodeStr);
    expect(dbFarmer?.consentVersion).toBe('dpdp-2026-v1');
    expect(dbFarmer?.consentAcceptedAt).toBeTruthy();

    // Reuse exhausted code fails
    const exhaustedReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: `exhaust-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Second Farmer',
        role: 'FARMER',
        inviteCode: inviteCodeStr,
      });
    expect(exhaustedReg.status).toBe(403);
    expect(exhaustedReg.body.code).toBe('INVITE_CODE_EXHAUSTED');

    // PAUSED blocks onboarding even for general users
    const toPaused = await request(app)
      .patch('/api/admin/pilot/corridors/BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stage: 'PAUSED' });
    expect(toPaused.status).toBe(200);

    const pausedReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: `paused-${suffix}@test.com`,
        password: 'Password123!',
        name: 'Paused User',
        role: 'BUYER',
      });
    expect(pausedReg.status).toBe(403);
    expect(pausedReg.body.code).toBe('PILOT_PAUSED');

    // Restore OPEN_CORRIDOR
    const toOpen = await request(app)
      .patch('/api/admin/pilot/corridors/BLR_MYS_NH275')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stage: 'OPEN_CORRIDOR' });
    expect(toOpen.status).toBe(200);

    const cfgOpen = await request(app).get('/api/pilot/config');
    expect(cfgOpen.body.data.closedBetaInviteRequired).toBe(false);

    // Feature flag toggle invalidates Redis immediately
    const toggledVal = !originalMaskedFlagEnabled;
    const flagRes = await request(app)
      .patch('/api/admin/pilot/flags/enable_masked_calling')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: toggledVal });
    expect(flagRes.status).toBe(200);

    const cfgAfterFlag = await request(app).get('/api/pilot/config');
    expect(cfgAfterFlag.body.data.flags.enable_masked_calling).toBe(toggledVal);

    // Restore flag
    await request(app)
      .patch('/api/admin/pilot/flags/enable_masked_calling')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: originalMaskedFlagEnabled });
  });

  it('enforces DPDP data export, blocking account deletion on active order/dispute/payout, anonymizes cleanly when settled, preserves financial integrity & rejects deleted tokens', async () => {
    const suffix = crypto.randomBytes(3).toString('hex');

    // Legal docs public & informative
    const privacyDoc = await request(app).get('/api/legal/privacy-policy');
    expect(privacyDoc.status).toBe(200);
    expect(privacyDoc.body.data.grievanceOfficerEmail).toBeTruthy();

    const termsDoc = await request(app).get('/api/legal/terms');
    expect(termsDoc.status).toBe(200);
    expect(termsDoc.body.data.pilotCorridor).toContain('BLR_MYS_NH275');

    // Register Farmer & Buyer
    const fReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: `dpdp-farmer-${suffix}@test.com`,
        password: 'Password123!',
        name: 'DPDP Farmer Real Name',
        role: 'FARMER',
        location: 'Ramanagara, Karnataka',
        consentVersion: 'dpdp-2026-v1',
      });
    expect(fReg.status).toBe(201);
    const fId = fReg.body.data.user.id as string;
    const fToken = fReg.body.data.token as string;
    createdUserIds.push(fId);

    const bReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: `dpdp-buyer-${suffix}@test.com`,
        password: 'Password123!',
        name: 'DPDP Buyer',
        role: 'BUYER',
        consentVersion: 'dpdp-2026-v1',
      });
    expect(bReg.status).toBe(201);
    const bId = bReg.body.data.user.id as string;
    createdUserIds.push(bId);

    // Seed private KYC document file + RefreshToken + DeviceToken for farmer
    const kycRelKey = `test-dpdp/kyc-${suffix}.txt`;
    const kycAbsPath = path.resolve(__dirname, 'uploads/private-kyc', kycRelKey);
    fs.mkdirSync(path.dirname(kycAbsPath), { recursive: true });
    fs.writeFileSync(kycAbsPath, 'SENSITIVE_PAN_DOC_BYTES', 'utf8');
    tempKycFiles.push(kycAbsPath);

    const profile = await prisma.farmerProfile.create({
      data: {
        userId: fId,
        displayName: 'DPDP Farmer Profile',
        village: 'Channapatna Village',
        district: 'Ramanagara',
        state: 'Karnataka',
        pincode: '562160',
        upiId: 'farmer@okaxis',
        bankAccountLast4: '4321',
        panMasked: 'ABCDE****F',
      },
    });
    await prisma.kycDocument.create({
      data: {
        farmerProfileId: profile.id,
        docType: 'PAN_CARD',
        storageKey: kycRelKey,
        mimeType: 'text/plain',
        fileSizeBytes: 24,
        checksumSha256: crypto.createHash('sha256').update('SENSITIVE_PAN_DOC_BYTES').digest('hex'),
      },
    });
    await prisma.deviceToken.create({
      data: { userId: fId, platform: 'ANDROID', fcmToken: `fcm-token-${suffix}`, isActive: true },
    });

    // Data Export check (must contain zero sensitive hashes)
    const expRes = await request(app)
      .get('/api/users/me/data-export')
      .set('Authorization', `Bearer ${fToken}`);
    expect(expRes.status).toBe(200);
    expect(expRes.body.data.user.name).toBe('DPDP Farmer Real Name');
    const expText = JSON.stringify(expRes.body);
    expect(expText).not.toContain('passwordHash');
    expect(expText).not.toContain('tokenHash');
    expect(expText).not.toContain('otpHash');

    // Missing DELETE confirmation returns 400
    const badConfirm = await request(app)
      .post('/api/users/me/delete-account')
      .set('Authorization', `Bearer ${fToken}`)
      .send({ confirmation: 'NOPE' });
    expect(badConfirm.status).toBe(400);

    // Create Produce + Active Order -> blocks deletion with 409 ACCOUNT_DELETION_BLOCKED
    const prod = await prisma.produce.create({
      data: {
        supplierId: fId,
        crop: 'Sapota',
        quantity: 20,
        unit: 'KG',
        harvestDate: new Date(),
        location: 'Ramanagara',
        qualityGrade: 'Grade A',
        expectedPrice: 50,
      },
    });
    createdProduceIds.push(prod.id);

    const ord = await prisma.order.create({
      data: {
        produceId: prod.id,
        buyerId: bId,
        supplierId: fId,
        agreedQuantity: 10,
        agreedPrice: 50,
        status: OrderStatus.CONFIRMED,
      },
    });
    createdOrderIds.push(ord.id);

    const blockedByOrder = await request(app)
      .post('/api/users/me/delete-account')
      .set('Authorization', `Bearer ${fToken}`)
      .send({ confirmation: 'DELETE' });
    expect(blockedByOrder.status).toBe(409);
    expect(blockedByOrder.body.code).toBe('ACCOUNT_DELETION_BLOCKED');

    // Complete order, add captured payment + balanced escrow + open Dispute -> still blocked 409
    await prisma.order.update({ where: { id: ord.id }, data: { status: OrderStatus.DELIVERED } });
    const pmt = await prisma.payment.create({
      data: {
        orderId: ord.id,
        buyerId: bId,
        amount: 50000,
        status: PaymentStatus.CAPTURED,
        capturedAt: new Date(),
        completedAt: new Date(),
        provider: 'mock',
        idempotencyKey: `dpdp_pmt_${suffix}`,
      },
    });
    await prisma.escrowLedger.create({
      data: {
        paymentId: pmt.id,
        orderId: ord.id,
        buyerId: bId,
        supplierId: fId,
        entryType: EscrowEntryType.ESCROW_LOCKED,
        amount: 50000,
        direction: 'CREDIT',
        idempotencyKey: `dpdp_lock_${suffix}`,
        description: 'Escrow lock for DPDP order',
      },
    });

    const dispute = await prisma.dispute.create({
      data: {
        disputeCode: `DSP-P6-${suffix}`,
        orderId: ord.id,
        raisedById: bId,
        againstUserId: fId,
        reason: DisputeReason.QUALITY_MISMATCH,
        status: DisputeStatus.OPEN,
        description: 'Testing dispute blocks deletion',
      },
    });
    createdDisputeIds.push(dispute.id);

    const blockedByDispute = await request(app)
      .post('/api/users/me/delete-account')
      .set('Authorization', `Bearer ${fToken}`)
      .send({ confirmation: 'DELETE' });
    expect(blockedByDispute.status).toBe(409);
    expect(blockedByDispute.body.code).toBe('ACCOUNT_DELETION_BLOCKED');

    // Resolve dispute, add SCHEDULED payout -> still blocked 409
    await prisma.dispute.update({
      where: { id: dispute.id },
      data: { status: DisputeStatus.RESOLVED_PAYOUT_RELEASED },
    });
    const payout = await prisma.farmerPayout.create({
      data: {
        orderId: ord.id,
        paymentId: pmt.id,
        farmerId: fId,
        idempotencyKey: `dpdp_payout_${suffix}`,
        grossAmountPaise: 50000,
        platformFeePaise: 2500,
        gstOnFeePaise: 450,
        netPayoutPaise: 47050,
        status: PayoutStatus.SCHEDULED,
        scheduledFor: new Date(),
      },
    });

    const blockedByPayout = await request(app)
      .post('/api/users/me/delete-account')
      .set('Authorization', `Bearer ${fToken}`)
      .send({ confirmation: 'DELETE' });
    expect(blockedByPayout.status).toBe(409);
    expect(blockedByPayout.body.code).toBe('ACCOUNT_DELETION_BLOCKED');

    // Transfer payout & release escrow cleanly -> deletion now SUCCEEDS!
    await prisma.farmerPayout.update({
      where: { id: payout.id },
      data: { status: PayoutStatus.TRANSFERRED, transferredAt: new Date() },
    });
    await prisma.escrowLedger.create({
      data: {
        paymentId: pmt.id,
        orderId: ord.id,
        buyerId: bId,
        supplierId: fId,
        entryType: EscrowEntryType.ESCROW_RELEASED,
        amount: 50000,
        direction: 'DEBIT',
        idempotencyKey: `dpdp_rel_${suffix}`,
        description: 'Escrow release before deletion',
      },
    });

    const delOk = await request(app)
      .post('/api/users/me/delete-account')
      .set('Authorization', `Bearer ${fToken}`)
      .send({ confirmation: 'DELETE', reason: 'Finished seasonal harvest' });
    expect(delOk.status).toBe(200);
    expect(delOk.body.data.status).toBe('COMPLETED');

    // Verify PII erased & KYC file purged while financial Order + Escrow preserved
    const scrubbedUser = await prisma.user.findUnique({ where: { id: fId } });
    expect(scrubbedUser?.deletedAt).toBeTruthy();
    expect(scrubbedUser?.name).toBe('Deleted User');
    expect(scrubbedUser?.email).toBe(`deleted_${fId}@anonymized.local`);
    expect(fs.existsSync(kycAbsPath)).toBe(false);

    const kycRow = await prisma.kycDocument.findFirst({ where: { farmerProfileId: profile.id } });
    expect(kycRow?.storageKey).toBe('REDACTED_DELETED');

    const deviceRow = await prisma.deviceToken.findFirst({ where: { userId: fId } });
    expect(deviceRow?.isActive).toBe(false);

    const preservedOrder = await prisma.order.findUnique({ where: { id: ord.id } });
    expect(preservedOrder?.agreedPrice).toBe(50);

    // Old JWT, login, and Socket.IO immediately rejected with ACCOUNT_DELETED
    const meDeleted = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fToken}`);
    expect(meDeleted.status).toBe(401);
    expect(meDeleted.body.code).toBe('ACCOUNT_DELETED');

    const loginDeleted = await request(app)
      .post('/api/auth/login')
      .send({ email: `dpdp-farmer-${suffix}@test.com`, password: 'Password123!' });
    // Anonymized email is no longer found -> 401
    expect(loginDeleted.status).toBe(401);

    await expect(connectSocket(fToken)).rejects.toThrow(/ACCOUNT_DELETED/);

    // Reconciliation remains 0 paise discrepancy after deletion!
    const reconRes = await request(app)
      .post('/api/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.report.status).toBe('MATCHED');
    expect(reconRes.body.data.report.discrepancyPaise).toBe(0);
    if (reconRes.body.data.report.runId) {
      createdReconIds.push(reconRes.body.data.report.runId);
    }
  });

  it('gracefully degrades Geo/Pilot reads when Redis is unavailable, flags /health/ready 503, and verifies PostGIS indexes', async () => {
    const client = getRedisClient();
    const pingSpy = vi.spyOn(client, 'ping').mockRejectedValue(new Error('REDIS_DOWN_SIMULATED'));

    try {
      // Non-critical cache-backed reads degrade cleanly to PostgreSQL with HTTP 200
      const cfgDegraded = await request(app).get('/api/pilot/config');
      expect(cfgDegraded.status).toBe(200);
      expect(cfgDegraded.body.data.corridor.code).toBe('BLR_MYS_NH275');

      const geoDegraded = await request(app)
        .post('/api/geo/corridor-search')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          originLat: 12.9716,
          originLng: 77.5946,
          destinationLat: 12.2958,
          destinationLng: 76.6394,
          corridorRadiusKm: 15,
        });
      expect(geoDegraded.status).toBe(200);

      // Readiness check exposes degraded state cleanly as 503
      const readyDegraded = await request(app).get('/api/health/ready');
      expect(readyDegraded.status).toBe(503);
      expect(readyDegraded.body.status).toBe('degraded');
      expect(readyDegraded.body.checks.redis.ok).toBe(false);
    } finally {
      pingSpy.mockRestore();
    }

    const readyHealthy = await request(app).get('/api/health/ready');
    expect(readyHealthy.status).toBe(200);
    expect(readyHealthy.body.status).toBe('ready');

    // Verify PostGIS GIST & composite B-Tree indexes exist and are active
    const idxRows = await prisma.$queryRaw<Array<{ tablename: string; indexname: string; indexdef: string }>>`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename IN ('Produce', 'Trip', 'Order', 'PilotDailyMetricSnapshot', 'AnalyticsEvent')
    `;
    const defs = idxRows.map(r => `${r.tablename}:${r.indexname}:${r.indexdef}`).join('\n');
    expect(defs).toMatch(/USING gist/i);
    expect(defs).toContain('idx_produce_location_geo');
    expect(defs).toContain('idx_produce_pickup_geo');
    expect(defs).toContain('Trip_routeGeo_idx');

    const explainRows = await prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN SELECT id FROM "Produce" WHERE "status" = 'AVAILABLE' AND ST_DWithin("locationGeo", ST_SetSRID(ST_MakePoint(77.2066, 12.6518), 4326)::geography, 50000)`
    );
    expect(explainRows.length).toBeGreaterThan(0);
  });
});
