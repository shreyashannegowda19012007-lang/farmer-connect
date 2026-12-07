import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function syncUserGeo(id: string, lat: number, lng: number) {
  await prisma.$executeRaw`
    UPDATE "User"
    SET "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "id" = ${id}
  `;
}

async function syncFarmGeo(id: string, lat: number, lng: number) {
  await prisma.$executeRaw`
    UPDATE "Farm"
    SET "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "id" = ${id}
  `;
}

async function syncProduceGeo(id: string, lat: number, lng: number, pickupLat?: number, pickupLng?: number) {
  await prisma.$executeRaw`
    UPDATE "Produce"
    SET "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography,
        "pickupGeo" = ST_SetSRID(ST_MakePoint(${pickupLng ?? lng}, ${pickupLat ?? lat}), 4326)::geography
    WHERE "id" = ${id}
  `;
}

function ensureSeedAssets(): { publicPhotoKey: string; kycKeys: [string, string] } {
  const uploadsRoot = path.resolve(__dirname, '../uploads');
  const publicDir = path.join(uploadsRoot, 'public', 'seed');
  const privateDir = path.join(uploadsRoot, 'private-kyc', 'seed');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.mkdirSync(privateDir, { recursive: true });

  // Valid 1x1 PNG pixel so browser <img> tags load 200 OK in local/E2E runs
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  const publicPhotoKey = 'seed/tomato-grade-a.png';
  fs.writeFileSync(path.join(uploadsRoot, 'public', publicPhotoKey), tinyPng);

  const kycFrontKey = 'seed/kyc-aadhaar-front.png';
  const kycBankKey = 'seed/kyc-bank-passbook.png';
  fs.writeFileSync(path.join(uploadsRoot, 'private-kyc', kycFrontKey), tinyPng);
  fs.writeFileSync(path.join(uploadsRoot, 'private-kyc', kycBankKey), tinyPng);

  return { publicPhotoKey, kycKeys: [kycFrontKey, kycBankKey] };
}

async function main() {
  console.log('Starting seed...');

  const { publicPhotoKey, kycKeys } = ensureSeedAssets();
  const apiBase = (process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 3001}`).replace(/\/$/, '');
  const passwordHash = await bcrypt.hash('password123', 10);

  // Bengaluru -> Mysuru highway corridor reference points
  const coords = {
    farmer: { lat: 12.7150, lng: 77.2810 },         // Ramanagara / Channapatna corridor
    farmerPending: { lat: 12.5218, lng: 76.8951 },  // Mandya (Bengaluru-Mysuru corridor)
    farmerUnverified: { lat: 12.2958, lng: 76.6394 }, // Mysuru corridor
    fpo: { lat: 15.3647, lng: 75.1240 },            // Hubballi
    buyer: { lat: 12.9716, lng: 77.5946 },          // Bengaluru
    admin: { lat: 28.6139, lng: 77.2090 },          // Delhi
  };

  // 1. Primary Verified Demo Farmer (keeps Phase 1 email + password + stock intact)
  const farmer = await prisma.user.upsert({
    where: { email: 'farmer@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543210',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      latitude: coords.farmer.lat,
      longitude: coords.farmer.lng,
    },
    create: {
      email: 'farmer@demo.com',
      passwordHash,
      phone: '+919876543210',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      name: 'Demo Farmer',
      location: 'Ramanagara, Karnataka',
      latitude: coords.farmer.lat,
      longitude: coords.farmer.lng,
      role: 'FARMER',
    },
  });
  await syncUserGeo(farmer.id, coords.farmer.lat, coords.farmer.lng);

  // 2. Pending KYC Farmer on Bengaluru-Mysuru corridor (for Admin Approval Console v1)
  const farmerPending = await prisma.user.upsert({
    where: { email: 'farmer-pending@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543214',
      phoneVerified: true,
      verificationStatus: 'PENDING',
      latitude: coords.farmerPending.lat,
      longitude: coords.farmerPending.lng,
    },
    create: {
      email: 'farmer-pending@demo.com',
      passwordHash,
      phone: '+919876543214',
      phoneVerified: true,
      verificationStatus: 'PENDING',
      name: 'Kaveri Pending Farmer',
      location: 'Mandya, Karnataka',
      latitude: coords.farmerPending.lat,
      longitude: coords.farmerPending.lng,
      role: 'FARMER',
    },
  });
  await syncUserGeo(farmerPending.id, coords.farmerPending.lat, coords.farmerPending.lng);

  // 3. Unverified Member Farmer linked to FPO
  const farmerUnverified = await prisma.user.upsert({
    where: { email: 'farmer-member@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543215',
      phoneVerified: true,
      verificationStatus: 'UNVERIFIED',
      latitude: coords.farmerUnverified.lat,
      longitude: coords.farmerUnverified.lng,
    },
    create: {
      email: 'farmer-member@demo.com',
      passwordHash,
      phone: '+919876543215',
      phoneVerified: true,
      verificationStatus: 'UNVERIFIED',
      name: 'Mysuru Member Farmer',
      location: 'Mysuru, Karnataka',
      latitude: coords.farmerUnverified.lat,
      longitude: coords.farmerUnverified.lng,
      role: 'FARMER',
    },
  });
  await syncUserGeo(farmerUnverified.id, coords.farmerUnverified.lat, coords.farmerUnverified.lng);

  // 4. FPO, Buyer, Admin
  const fpo = await prisma.user.upsert({
    where: { email: 'fpo@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543211',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      latitude: coords.fpo.lat,
      longitude: coords.fpo.lng,
    },
    create: {
      email: 'fpo@demo.com',
      passwordHash,
      phone: '+919876543211',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      name: 'Demo FPO',
      location: 'Hubballi, Karnataka',
      latitude: coords.fpo.lat,
      longitude: coords.fpo.lng,
      role: 'FPO',
    },
  });
  await syncUserGeo(fpo.id, coords.fpo.lat, coords.fpo.lng);

  const buyer = await prisma.user.upsert({
    where: { email: 'buyer@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543212',
      phoneVerified: true,
      latitude: coords.buyer.lat,
      longitude: coords.buyer.lng,
    },
    create: {
      email: 'buyer@demo.com',
      passwordHash,
      phone: '+919876543212',
      phoneVerified: true,
      name: 'Demo Buyer',
      location: 'Bengaluru',
      latitude: coords.buyer.lat,
      longitude: coords.buyer.lng,
      role: 'BUYER',
    },
  });
  await syncUserGeo(buyer.id, coords.buyer.lat, coords.buyer.lng);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543213',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      latitude: coords.admin.lat,
      longitude: coords.admin.lng,
    },
    create: {
      email: 'admin@demo.com',
      passwordHash,
      phone: '+919876543213',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      name: 'Demo Admin',
      location: 'Delhi',
      latitude: coords.admin.lat,
      longitude: coords.admin.lng,
      role: 'ADMIN',
    },
  });
  await syncUserGeo(admin.id, coords.admin.lat, coords.admin.lng);

  console.log('Users seeded');

  // 5. Farmer Profiles & KYC Documents
  const checksum = crypto.createHash('sha256').update('seed-kyc').digest('hex');

  const verifiedProfile = await prisma.farmerProfile.upsert({
    where: { userId: farmer.id },
    update: {},
    create: {
      userId: farmer.id,
      displayName: 'Demo Farmer Farms',
      preferredLanguage: 'en',
      village: 'Bidadi',
      district: 'Ramanagara',
      state: 'Karnataka',
      pincode: '562109',
      upiId: 'demofarmer@okicici',
      bankAccountLast4: '4321',
      ifscCode: 'SBIN0001234',
      kycProviderRef: 'SANDBOX-SEED-VERIFIED',
      kycSubmittedAt: new Date(),
      kycReviewedAt: new Date(),
      kycReviewedById: admin.id,
      documents: {
        create: [
          {
            docType: 'AADHAAR_FRONT',
            storageKey: kycKeys[0],
            mimeType: 'image/png',
            fileSizeBytes: 68,
            checksumSha256: checksum,
            status: 'VERIFIED',
          },
          {
            docType: 'BANK_PASSBOOK',
            storageKey: kycKeys[1],
            mimeType: 'image/png',
            fileSizeBytes: 68,
            checksumSha256: checksum,
            status: 'VERIFIED',
          },
        ],
      },
    },
  });

  await prisma.farmerProfile.upsert({
    where: { userId: farmerPending.id },
    update: {},
    create: {
      userId: farmerPending.id,
      displayName: 'Kaveri Corridor Farm',
      preferredLanguage: 'kn',
      village: 'Maddur',
      district: 'Mandya',
      state: 'Karnataka',
      pincode: '571428',
      upiId: 'kaveri@ybl',
      bankAccountLast4: '8765',
      ifscCode: 'CNRB0004567',
      kycProviderRef: 'SANDBOX-SEED-PENDING',
      kycSubmittedAt: new Date(),
      documents: {
        create: [
          {
            docType: 'AADHAAR_FRONT',
            storageKey: kycKeys[0],
            mimeType: 'image/png',
            fileSizeBytes: 68,
            checksumSha256: checksum,
            status: 'UPLOADED',
          },
          {
            docType: 'BANK_PASSBOOK',
            storageKey: kycKeys[1],
            mimeType: 'image/png',
            fileSizeBytes: 68,
            checksumSha256: checksum,
            status: 'UPLOADED',
          },
        ],
      },
    },
  });

  await prisma.farmerProfile.upsert({
    where: { userId: farmerUnverified.id },
    update: { fpoId: fpo.id },
    create: {
      userId: farmerUnverified.id,
      displayName: 'Mysuru FPO Grower',
      preferredLanguage: 'kn',
      village: 'Nanjangud',
      district: 'Mysuru',
      state: 'Karnataka',
      pincode: '571301',
      fpoId: fpo.id,
    },
  });

  // FPO Membership linking fpo@demo.com -> farmer-member@demo.com
  await prisma.fpoMembership.upsert({
    where: { fpoUserId_farmerUserId: { fpoUserId: fpo.id, farmerUserId: farmerUnverified.id } },
    update: { status: 'ACTIVE', canManageListings: true },
    create: {
      fpoUserId: fpo.id,
      farmerUserId: farmerUnverified.id,
      status: 'ACTIVE',
      canManageListings: true,
      canReceivePayouts: false,
    },
  });

  console.log('Farmer profiles, KYC docs & FPO membership seeded:', verifiedProfile.id);

  // 6. Seed Farms on Bengaluru-Mysuru corridor
  let farm = await prisma.farm.findFirst({ where: { ownerId: farmer.id } });
  if (!farm) {
    farm = await prisma.farm.create({
      data: {
        ownerId: farmer.id,
        name: 'Ramanagara NH-275 Green Farm',
        address: 'NH-275 Bengaluru-Mysuru Expressway, Ramanagara, Karnataka',
        latitude: coords.farmer.lat,
        longitude: coords.farmer.lng,
        verificationStatus: 'VERIFIED',
      },
    });
    await syncFarmGeo(farm.id, coords.farmer.lat, coords.farmer.lng);
  }

  let pendingFarm = await prisma.farm.findFirst({ where: { ownerId: farmerPending.id } });
  if (!pendingFarm) {
    pendingFarm = await prisma.farm.create({
      data: {
        ownerId: farmerPending.id,
        name: 'Mandya Sugarcane & Tomato Plot',
        address: 'Maddur Bypass Road, Mandya, Karnataka',
        latitude: coords.farmerPending.lat,
        longitude: coords.farmerPending.lng,
        verificationStatus: 'PENDING',
      },
    });
    await syncFarmGeo(pendingFarm.id, coords.farmerPending.lat, coords.farmerPending.lng);
  }

  // 7. Seed rich produce with photo, units, pickup window & pickup Geo
  let produce = await prisma.produce.findFirst({ where: { supplierId: farmer.id } });
  if (!produce) {
    produce = await prisma.produce.create({
      data: {
        supplierId: farmer.id,
        farmId: farm.id,
        crop: 'Tomato',
        quantity: 500,
        unit: 'KG',
        listingTier: 'BOTH',
        minOrderQty: 1,
        maxOrderQty: 500,
        harvestDate: new Date('2026-09-12T00:00:00Z'),
        availableFrom: new Date('2026-09-12T06:00:00Z'),
        availableUntil: new Date('2027-12-31T18:00:00Z'),
        location: 'Karnataka',
        latitude: coords.farmer.lat,
        longitude: coords.farmer.lng,
        pickupPointName: 'Ramanagara NH-275 Layby',
        pickupInstructions: 'Collect crates at cold-shed gate before 6 PM',
        pickupLat: coords.farmer.lat,
        pickupLng: coords.farmer.lng,
        qualityGrade: 'Grade A',
        expectedPrice: 29,
        status: 'AVAILABLE',
        photos: {
          create: [
            {
              storageKey: publicPhotoKey,
              publicUrl: `${apiBase}/uploads/public/${publicPhotoKey}`,
              thumbnailUrl: `${apiBase}/uploads/public/${publicPhotoKey}`,
              width: 1,
              height: 1,
              sortOrder: 0,
              isPrimary: true,
            },
          ],
        },
      },
    });
    await syncProduceGeo(produce.id, coords.farmer.lat, coords.farmer.lng, coords.farmer.lat, coords.farmer.lng);
    console.log('Produce & photo seeded');
  }

  // 8. Seed open requirement (500 kg remaining open from initial 1000 kg requirement)
  let req = await prisma.requirement.findFirst({ where: { buyerId: buyer.id } });
  if (!req) {
    req = await prisma.requirement.create({
      data: {
        buyerId: buyer.id,
        crop: 'Tomato',
        quantity: 500,
        qualityGrade: 'Grade A',
        deliveryLocation: 'Bengaluru · 15 Sep',
        status: 'OPEN',
      },
    });
    console.log('Requirement seeded');
  }

  // 9. Seed confirmed order for the already-allocated 500 kg
  let order = await prisma.order.findFirst({ where: { produceId: produce.id } });
  if (!order) {
    order = await prisma.order.create({
      data: {
        produceId: produce.id,
        requirementId: req.id,
        buyerId: buyer.id,
        supplierId: farmer.id,
        agreedQuantity: 500,
        agreedPrice: 28,
        status: 'CONFIRMED',
        events: {
          create: [
            {
              status: 'PENDING',
              description: 'Order placed by Demo Buyer',
              location: 'Bengaluru',
            },
            {
              status: 'CONFIRMED',
              description: 'Order confirmed between Demo Buyer and Demo Farmer',
              location: 'Karnataka',
            },
          ],
        },
      },
    });
    console.log('Order seeded');
  }

  console.log('Seed completed successfully!');
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
