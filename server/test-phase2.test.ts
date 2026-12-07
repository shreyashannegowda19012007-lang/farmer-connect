import fs from 'fs/promises';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { AuditAction, KycDocumentType, Role, VerificationStatus } from '@prisma/client';
import app from './src/index';
import { prisma } from './src/infra/prisma';
import { closeQueues } from './src/infra/queues';
import { closeRedis } from './src/infra/redis';

describe('Phase 2: Farmer Onboarding, KYC Privacy, Rich Produce, Photos & FPO Sub-Accounts', () => {
  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdFarmIds: string[] = [];

  let adminToken: string;
  let adminId: string;
  let buyerToken: string;
  let buyerId: string;
  let fpoUserId: string;
  let fpoToken: string;
  let otherFpoToken: string;
  let tinyPngBuffer: Buffer;
  let tinyJpegBuffer: Buffer;

  beforeAll(async () => {
    const secret = process.env.JWT_SECRET!;
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    const buyer = await prisma.user.findFirst({ where: { email: 'buyer@demo.com' } });
    if (!admin || !buyer) throw new Error('Seed admin or buyer missing');
    adminId = admin.id;
    buyerId = buyer.id;
    adminToken = jwt.sign({ userId: admin.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });
    buyerToken = jwt.sign({ userId: buyer.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const ts = Date.now();
    const fpo1 = await prisma.user.create({
      data: {
        email: `p2-fpo1-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase2 FPO 1',
        role: Role.FPO,
        location: 'Mandya',
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    fpoUserId = fpo1.id;
    createdUserIds.push(fpo1.id);
    fpoToken = jwt.sign({ userId: fpo1.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    const fpo2 = await prisma.user.create({
      data: {
        email: `p2-fpo2-${ts}@test.com`,
        passwordHash: 'hash',
        name: 'Phase2 FPO 2',
        role: Role.FPO,
        location: 'Hassan',
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    createdUserIds.push(fpo2.id);
    otherFpoToken = jwt.sign({ userId: fpo2.id }, secret, { algorithm: 'HS256', expiresIn: '15m' });

    tinyPngBuffer = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 46, g: 139, b: 87 } },
    })
      .png()
      .toBuffer();

    tinyJpegBuffer = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 220, g: 80, b: 60 } },
    })
      .jpeg()
      .toBuffer();
  });

  afterAll(async () => {
    await closeQueues();

    // Clean up physical test files uploaded under server/uploads for test produce & users
    const uploadsRoot = path.resolve(__dirname, 'uploads');
    for (const produceId of createdProduceIds) {
      await fs.rm(path.join(uploadsRoot, 'public', 'produce', produceId), { recursive: true, force: true });
    }
    for (const userId of createdUserIds) {
      await fs.rm(path.join(uploadsRoot, 'private-kyc', 'kyc', userId), { recursive: true, force: true });
    }

    if (createdOrderIds.length > 0) {
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.orderEvent.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdProduceIds.length > 0) {
      await prisma.producePhoto.deleteMany({ where: { produceId: { in: createdProduceIds } } });
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdFarmIds.length > 0) {
      await prisma.farm.deleteMany({ where: { id: { in: createdFarmIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.fpoMembership.deleteMany({
        where: { OR: [{ fpoUserId: { in: createdUserIds } }, { farmerUserId: { in: createdUserIds } }] },
      });
      await prisma.kycDocument.deleteMany({ where: { farmerProfile: { userId: { in: createdUserIds } } } });
      await prisma.farmerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.farm.deleteMany({ where: { ownerId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({
        where: {
          OR: [{ actorId: { in: createdUserIds } }, { entityId: { in: [...createdUserIds, ...createdProduceIds] } }],
        },
      });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    await closeRedis();
  });

  describe('1. Onboarding, Private KYC Storage, Signed URLs, Admin Review & Publish Gate', () => {
    let farmerId: string;
    let farmerToken: string;
    let aadhaarDocId: string;
    let aadhaarStorageKey: string;

    beforeAll(async () => {
      const ts = Date.now();
      const farmer = await prisma.user.create({
        data: {
          email: `p2-kyc-farmer-${ts}@test.com`,
          passwordHash: 'hash',
          name: 'Kaveri Patil',
          role: Role.FARMER,
          location: 'Mandya',
          phoneVerified: true,
          verificationStatus: VerificationStatus.UNVERIFIED,
        },
      });
      farmerId = farmer.id;
      createdUserIds.push(farmerId);
      farmerToken = jwt.sign({ userId: farmerId }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '15m' });
    });

    it('rejects incomplete KYC submission, saves profile & farm, and validates magic bytes on upload', async () => {
      const initial = await request(app)
        .get('/api/farmers/me/onboarding')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(initial.status).toBe(200);
      expect(initial.body.data.onboarding.verificationStatus).toBe('UNVERIFIED');
      expect(initial.body.data.onboarding.profileComplete).toBe(false);

      const earlySubmit = await request(app)
        .post('/api/farmers/me/kyc/submit')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(earlySubmit.status).toBe(400);

      // Save Indian profile (full bank account masked to last4; never leaked back)
      const profRes = await request(app)
        .put('/api/farmers/me/profile')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({
          displayName: 'Kaveri Patil',
          preferredLanguage: 'kn',
          village: 'Srirangapatna',
          district: 'Mandya',
          state: 'Karnataka',
          pincode: '571438',
          upiId: 'kaveri@okicici',
          bankAccountNumber: '123456789012',
          ifscCode: 'ICIC0001234',
        });
      expect(profRes.status).toBe(200);
      expect(profRes.body.data.profile.bankAccountLast4).toBe('9012');
      expect(JSON.stringify(profRes.body)).not.toContain('123456789012');

      // Map farm
      const farmRes = await request(app)
        .post('/api/farmers/me/farms')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({
          name: 'Cauvery Irrigated Plot',
          address: 'Srirangapatna, Mandya',
          latitude: 12.4237,
          longitude: 76.6829,
        });
      expect(farmRes.status).toBe(201);
      createdFarmIds.push(farmRes.body.data.farm.id);

      // Spoofed file signature must be rejected
      const fakeUpload = await request(app)
        .post('/api/farmers/me/kyc/documents')
        .set('Authorization', `Bearer ${farmerToken}`)
        .field('docType', KycDocumentType.AADHAAR_FRONT)
        .attach('file', Buffer.from('not-actually-an-image'), { filename: 'spoof.jpg', contentType: 'image/jpeg' });
      expect(fakeUpload.status).toBe(400);

      // Valid PNG identity document upload goes to private storage (never public)
      const idRes = await request(app)
        .post('/api/farmers/me/kyc/documents')
        .set('Authorization', `Bearer ${farmerToken}`)
        .field('docType', KycDocumentType.AADHAAR_FRONT)
        .attach('file', tinyPngBuffer, { filename: 'aadhaar.png', contentType: 'image/png' });
      expect(idRes.status).toBe(201);
      aadhaarDocId = idRes.body.data.document.id;
      aadhaarStorageKey = idRes.body.data.document.storageKey;
      expect(idRes.body.data.document.publicUrl).toBeUndefined();

      // Must NOT be accessible via public static mount
      const publicLeakCheck = await request(app).get(`/uploads/public/${aadhaarStorageKey}`);
      expect(publicLeakCheck.status).toBe(404);

      // Supporting document upload
      const passbookRes = await request(app)
        .post('/api/farmers/me/kyc/documents')
        .set('Authorization', `Bearer ${farmerToken}`)
        .field('docType', KycDocumentType.BANK_PASSBOOK)
        .attach('file', tinyJpegBuffer, { filename: 'passbook.jpg', contentType: 'image/jpeg' });
      expect(passbookRes.status).toBe(201);
    });

    it('enforces REQUIRE_VERIFIED_FARMER_TO_PUBLISH gate while allowing DRAFT listings', async () => {
      const prev = process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH;
      process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH = 'true';
      try {
        const blockedRes = await request(app)
          .post('/api/produce')
          .set('Authorization', `Bearer ${farmerToken}`)
          .send({
            crop: 'Ragi',
            quantity: 50,
            harvestDate: '2026-12-20',
            location: 'Mandya',
            qualityGrade: 'Grade A',
            expectedPrice: 45,
            status: 'AVAILABLE',
          });
        expect(blockedRes.status).toBe(403);

        const draftRes = await request(app)
          .post('/api/produce')
          .set('Authorization', `Bearer ${farmerToken}`)
          .send({
            crop: 'Ragi',
            quantity: 50,
            harvestDate: '2026-12-20',
            location: 'Mandya',
            qualityGrade: 'Grade A',
            expectedPrice: 45,
            status: 'DRAFT',
          });
        expect(draftRes.status).toBe(201);
        expect(draftRes.body.data.produce.status).toBe('DRAFT');
        createdProduceIds.push(draftRes.body.data.produce.id);

        const promoteBlocked = await request(app)
          .patch(`/api/produce/${draftRes.body.data.produce.id}`)
          .set('Authorization', `Bearer ${farmerToken}`)
          .send({ status: 'AVAILABLE' });
        expect(promoteBlocked.status).toBe(403);
      } finally {
        process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH = prev ?? 'false';
      }
    });

    it('submits KYC, restricts admin queue to ADMIN, issues short-lived signed URL with AuditLog, and handles reject -> resubmit -> approve', async () => {
      const submitRes = await request(app)
        .post('/api/farmers/me/kyc/submit')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.verificationStatus).toBe('PENDING');
      expect(submitRes.body.data.providerMode).toBe('SANDBOX');

      // RBAC: Non-admin blocked from queue & signed URLs
      const buyerQueue = await request(app)
        .get('/api/admin/kyc/queue')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(buyerQueue.status).toBe(403);

      const farmerQueue = await request(app)
        .get('/api/admin/kyc/queue')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(farmerQueue.status).toBe(403);

      // Admin views queue
      const queueRes = await request(app)
        .get('/api/admin/kyc/queue?status=PENDING')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(queueRes.status).toBe(200);
      const entry = queueRes.body.data.queue.find((q: any) => q.id === farmerId);
      expect(entry).toBeDefined();

      // Admin fetches signed 5-min URL (creates KYC_DOCUMENT_VIEWED audit log)
      const signedRes = await request(app)
        .get(`/api/admin/kyc/${farmerId}/documents/${aadhaarDocId}/url`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(signedRes.status).toBe(200);
      expect(signedRes.body.data.expiresInSeconds).toBe(300);
      expect(signedRes.body.data.signedUrl).toContain('/api/media/private/');

      const urlPath = new URL(signedRes.body.data.signedUrl).pathname;
      const privateFetch = await request(app).get(urlPath);
      expect(privateFetch.status).toBe(200);
      expect(privateFetch.headers['cache-control']).toContain('no-store');

      // Expired private token returns 401
      const expiredToken = jwt.sign(
        { key: aadhaarStorageKey, contentType: 'image/png', typ: 'kyc-doc' },
        process.env.JWT_SECRET!,
        { algorithm: 'HS256', expiresIn: '-10s' }
      );
      const expiredFetch = await request(app).get(`/api/media/private/${expiredToken}`);
      expect(expiredFetch.status).toBe(401);

      const viewAudit = await prisma.auditLog.findFirst({
        where: { actorId: adminId, action: AuditAction.KYC_DOCUMENT_VIEWED, entityId: aadhaarDocId },
      });
      expect(viewAudit).not.toBeNull();

      // Admin rejects with reason
      const rejectRes = await request(app)
        .post(`/api/admin/kyc/${farmerId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Aadhaar border slightly cropped, please re-upload clear copy' });
      expect(rejectRes.status).toBe(200);

      const afterReject = await request(app)
        .get('/api/farmers/me/onboarding')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(afterReject.body.data.onboarding.verificationStatus).toBe('REJECTED');
      expect(afterReject.body.data.onboarding.rejectionReason).toContain('cropped');

      // Farmer resubmits and Admin approves
      const resubmit = await request(app)
        .post('/api/farmers/me/kyc/submit')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(resubmit.status).toBe(200);
      expect(resubmit.body.data.verificationStatus).toBe('PENDING');

      const approveRes = await request(app)
        .post(`/api/admin/kyc/${farmerId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(approveRes.status).toBe(200);

      const afterApprove = await request(app)
        .get('/api/farmers/me/onboarding')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(afterApprove.body.data.onboarding.verificationStatus).toBe('VERIFIED');
      expect(afterApprove.body.data.onboarding.rejectionReason).toBeNull();
    });
  });

  describe('2. Rich Produce Listings, Photo Upload (Max 5 & Delete), Pickup Geo & Order Bounds', () => {
    let verifiedFarmerToken: string;
    let richProduceId: string;
    let uploadedPhotoIds: string[] = [];

    beforeAll(async () => {
      const ts = Date.now();
      const verified = await prisma.user.create({
        data: {
          email: `p2-rich-farmer-${ts}@test.com`,
          passwordHash: 'hash',
          name: 'Rich Farmer',
          role: Role.FARMER,
          location: 'Mandya',
          verificationStatus: VerificationStatus.VERIFIED,
        },
      });
      createdUserIds.push(verified.id);
      verifiedFarmerToken = jwt.sign({ userId: verified.id }, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '15m' });
    });

    it('creates a rich listing, uploads up to 5 WebP photos, enforces max-5, and allows photo delete', async () => {
      const now = new Date();
      const until = new Date(now.getTime() + 14 * 86400_000);
      const createRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${verifiedFarmerToken}`)
        .send({
          crop: 'Banana',
          quantity: 100,
          unit: 'CRATE',
          listingTier: 'RETAIL_SMALL',
          minOrderQty: 5,
          maxOrderQty: 20,
          harvestDate: now.toISOString().slice(0, 10),
          availableFrom: now.toISOString(),
          availableUntil: until.toISOString(),
          location: 'Mandya Collection Center',
          pickupPointName: 'Mandya APMC Gate 2',
          pickupInstructions: 'Pickup between 6 AM and 11 AM',
          pickupLat: 12.5218,
          pickupLng: 76.8951,
          qualityGrade: 'Grade A',
          expectedPrice: 450,
        });
      expect(createRes.status).toBe(201);
      richProduceId = createRes.body.data.produce.id;
      createdProduceIds.push(richProduceId);
      expect(createRes.body.data.produce.unit).toBe('CRATE');
      expect(createRes.body.data.produce.listingTier).toBe('RETAIL_SMALL');
      expect(createRes.body.data.produce.pickupPointName).toBe('Mandya APMC Gate 2');

      // Upload 5 photos
      for (let i = 0; i < 5; i++) {
        const upRes = await request(app)
          .post(`/api/media/produce/${richProduceId}/photos`)
          .set('Authorization', `Bearer ${verifiedFarmerToken}`)
          .field('isPrimary', i === 0 ? 'true' : 'false')
          .attach('file', i % 2 === 0 ? tinyPngBuffer : tinyJpegBuffer, {
            filename: `banana-${i}.png`,
            contentType: i % 2 === 0 ? 'image/png' : 'image/jpeg',
          });
        expect(upRes.status).toBe(201);
        expect(upRes.body.data.photo.publicUrl).toContain('.webp');
        expect(upRes.body.data.photo.thumbnailUrl).toContain('-thumb.webp');
        uploadedPhotoIds.push(upRes.body.data.photo.id);
      }

      // Check uploaded photo is actually served cleanly
      const firstPhotoDetail = await request(app)
        .get(`/api/produce/${richProduceId}`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(firstPhotoDetail.status).toBe(200);
      expect(firstPhotoDetail.body.data.produce.photos.length).toBe(5);
      const firstPublicUrl = firstPhotoDetail.body.data.produce.photos[0].publicUrl as string;
      const staticFetch = await request(app).get(new URL(firstPublicUrl).pathname);
      expect(staticFetch.status).toBe(200);

      // 6th photo must be rejected with 400
      const sixthRes = await request(app)
        .post(`/api/media/produce/${richProduceId}/photos`)
        .set('Authorization', `Bearer ${verifiedFarmerToken}`)
        .attach('file', tinyPngBuffer, { filename: 'banana-6.png', contentType: 'image/png' });
      expect(sixthRes.status).toBe(400);

      // Delete one photo
      const delRes = await request(app)
        .delete(`/api/media/produce/${richProduceId}/photos/${uploadedPhotoIds[4]}`)
        .set('Authorization', `Bearer ${verifiedFarmerToken}`);
      expect(delRes.status).toBe(200);

      const afterDelDetail = await request(app)
        .get(`/api/produce/${richProduceId}`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(afterDelDetail.body.data.produce.photos.length).toBe(4);
    });

    it('enforces minOrderQty/maxOrderQty in POST /api/orders and supports rich & geo filters', async () => {
      const belowMin = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId: richProduceId, quantity: 3 });
      expect(belowMin.status).toBe(400);
      expect(belowMin.body.message.toLowerCase()).toContain('minimum');

      const aboveMax = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId: richProduceId, quantity: 25 });
      expect(aboveMax.status).toBe(400);
      expect(aboveMax.body.message.toLowerCase()).toContain('maximum');

      const validOrder = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId: richProduceId, quantity: 10 });
      expect(validOrder.status).toBe(201);
      createdOrderIds.push(validOrder.body.data.order.id);

      const listRes = await request(app)
        .get('/api/produce?verifiedOnly=true&listingTier=RETAIL_SMALL&unit=CRATE&availableNow=true&crop=banana')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(listRes.status).toBe(200);
      const found = listRes.body.data.produce.find((p: any) => p.id === richProduceId);
      expect(found).toBeDefined();
      expect(found.quantity).toBe(90);
      expect(found.supplier.verificationStatus).toBe('VERIFIED');

      const nearbyRes = await request(app)
        .get('/api/produce/nearby?lat=12.5218&lng=76.8951&radiusKm=10&verifiedOnly=true&listingTier=RETAIL_SMALL&unit=CRATE')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(nearbyRes.status).toBe(200);
      const nearbyFound = nearbyRes.body.data.produce.find((p: any) => p.id === richProduceId);
      expect(nearbyFound).toBeDefined();
      expect(nearbyFound.supplierVerified).toBe(true);
      expect(nearbyFound.primaryPhotoUrl).toContain('.webp');
    });
  });

  describe('3. FPO Sub-Accounts, Delegated Listing & Cross-FPO Tenant Isolation', () => {
    let memberFarmerId: string;
    let delegatedProduceId: string;
    let delegatedOrderId: string;

    it('adds a farmer member, creates delegated produce, uploads photos, views FPO orders/earnings, and isolates other FPOs', async () => {
      const phone = `+919${String(Date.now()).slice(-9)}`;
      const addRes = await request(app)
        .post('/api/fpo/members')
        .set('Authorization', `Bearer ${fpoToken}`)
        .send({
          name: 'FPO Member Ramesh',
          phone,
          location: 'Maddur, Mandya',
          canManageListings: true,
          canReceivePayouts: false,
        });
      expect(addRes.status).toBe(201);
      memberFarmerId = addRes.body.data.membership.farmerUserId;
      createdUserIds.push(memberFarmerId);

      // Verify FPO members list
      const listMembers = await request(app)
        .get('/api/fpo/members')
        .set('Authorization', `Bearer ${fpoToken}`);
      expect(listMembers.status).toBe(200);
      expect(listMembers.body.data.members.some((m: any) => m.farmerUserId === memberFarmerId)).toBe(true);

      // Cross-FPO check: FPO2 cannot update or list FPO1's member
      const otherList = await request(app)
        .get('/api/fpo/members')
        .set('Authorization', `Bearer ${otherFpoToken}`);
      expect(otherList.status).toBe(200);
      expect(otherList.body.data.members.some((m: any) => m.farmerUserId === memberFarmerId)).toBe(false);

      const otherPatch = await request(app)
        .patch(`/api/fpo/members/${memberFarmerId}`)
        .set('Authorization', `Bearer ${otherFpoToken}`)
        .send({ canManageListings: false });
      expect(otherPatch.status).toBe(404);

      // FPO2 cannot publish delegated listing for FPO1's member
      const otherCreate = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${otherFpoToken}`)
        .send({
          crop: 'Onion',
          quantity: 40,
          harvestDate: '2026-12-20',
          location: 'Maddur',
          qualityGrade: 'Grade A',
          expectedPrice: 30,
          forFarmerUserId: memberFarmerId,
        });
      expect(otherCreate.status).toBe(403);

      // FPO1 creates delegated listing on behalf of memberFarmerId
      const delProdRes = await request(app)
        .post('/api/produce')
        .set('Authorization', `Bearer ${fpoToken}`)
        .send({
          crop: 'Paddy',
          quantity: 120,
          unit: 'QUINTAL',
          listingTier: 'BULK_WHOLESALE',
          minOrderQty: 10,
          harvestDate: '2026-12-22',
          location: 'Maddur Godown',
          qualityGrade: 'Grade A',
          expectedPrice: 2300,
          forFarmerUserId: memberFarmerId,
        });
      expect(delProdRes.status).toBe(201);
      delegatedProduceId = delProdRes.body.data.produce.id;
      createdProduceIds.push(delegatedProduceId);
      expect(delProdRes.body.data.produce.supplierId).toBe(memberFarmerId);
      expect(delProdRes.body.data.produce.managedByFpoId).toBe(fpoUserId);

      // FPO2 cannot upload photos to FPO1's delegated listing
      const otherPhoto = await request(app)
        .post(`/api/media/produce/${delegatedProduceId}/photos`)
        .set('Authorization', `Bearer ${otherFpoToken}`)
        .attach('file', tinyPngBuffer, { filename: 'intrusion.png', contentType: 'image/png' });
      expect(otherPhoto.status).toBe(403);

      // FPO1 CAN upload photo to delegated listing
      const okPhoto = await request(app)
        .post(`/api/media/produce/${delegatedProduceId}/photos`)
        .set('Authorization', `Bearer ${fpoToken}`)
        .attach('file', tinyPngBuffer, { filename: 'paddy.png', contentType: 'image/png' });
      expect(okPhoto.status).toBe(201);

      // Buyer places order against delegated listing
      const orderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ produceId: delegatedProduceId, quantity: 20 });
      expect(orderRes.status).toBe(201);
      delegatedOrderId = orderRes.body.data.order.id;
      createdOrderIds.push(delegatedOrderId);

      // FPO2 cannot advance FPO1's delegated order
      const otherConfirm = await request(app)
        .patch(`/api/orders/${delegatedOrderId}/status`)
        .set('Authorization', `Bearer ${otherFpoToken}`)
        .send({ status: 'CONFIRMED' });
      expect(otherConfirm.status).toBe(403);

      // FPO1 CAN advance delegated order
      const fpoConfirm = await request(app)
        .patch(`/api/orders/${delegatedOrderId}/status`)
        .set('Authorization', `Bearer ${fpoToken}`)
        .send({ status: 'CONFIRMED' });
      expect(fpoConfirm.status).toBe(200);

      // FPO aggregated orders & simulated earnings include it
      const fpoOrders = await request(app)
        .get('/api/fpo/orders')
        .set('Authorization', `Bearer ${fpoToken}`);
      expect(fpoOrders.status).toBe(200);
      expect(fpoOrders.body.data.orders.some((o: any) => o.id === delegatedOrderId)).toBe(true);

      const fpoEarnings = await request(app)
        .get('/api/fpo/earnings')
        .set('Authorization', `Bearer ${fpoToken}`);
      expect(fpoEarnings.status).toBe(200);
      expect(fpoEarnings.body.data.earnings.isSimulation).toBe(true);
      expect(fpoEarnings.body.data.earnings.memberCount).toBe(1);
      expect(fpoEarnings.body.data.earnings.totalOrderValueInr).toBeGreaterThanOrEqual(46000);
    });
  });
});
