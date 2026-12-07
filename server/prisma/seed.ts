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

  // 3. Unverified Member Farmer linked to FPO (use +919876543216 so Traveller keeps +919876543215)
  const farmerUnverified = await prisma.user.upsert({
    where: { email: 'farmer-member@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543216',
      phoneVerified: true,
      verificationStatus: 'UNVERIFIED',
      latitude: coords.farmerUnverified.lat,
      longitude: coords.farmerUnverified.lng,
    },
    create: {
      email: 'farmer-member@demo.com',
      passwordHash,
      phone: '+919876543216',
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

  // 3b. Demo Traveller user (traveller@demo.com) & Verified Corridor Farmer (for multi-stop NH275 corridor)
  const traveller = await prisma.user.upsert({
    where: { email: 'traveller@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543215',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      latitude: coords.buyer.lat,
      longitude: coords.buyer.lng,
    },
    create: {
      email: 'traveller@demo.com',
      passwordHash,
      phone: '+919876543215',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      name: 'Demo Traveller',
      location: 'Bengaluru, Karnataka',
      latitude: coords.buyer.lat,
      longitude: coords.buyer.lng,
      role: 'TRAVELLER',
    },
  });
  await syncUserGeo(traveller.id, coords.buyer.lat, coords.buyer.lng);

  await prisma.travellerProfile.upsert({
    where: { userId: traveller.id },
    update: {},
    create: {
      userId: traveller.id,
      displayName: 'Ananya Highway Traveller',
      preferredLanguage: 'en',
      defaultVehicleType: 'SUV',
      vehicleNumber: 'KA01AB2026',
      emergencyContact: '+919900112233',
    },
  });

  const corridorFarmer = await prisma.user.upsert({
    where: { email: 'farmer-corridor@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543217',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      latitude: 12.6518, // Channapatna / Maddur corridor on NH275
      longitude: 77.2066,
    },
    create: {
      email: 'farmer-corridor@demo.com',
      passwordHash,
      phone: '+919876543217',
      phoneVerified: true,
      verificationStatus: 'VERIFIED',
      name: 'Channapatna Orchards',
      location: 'Channapatna, Karnataka',
      latitude: 12.6518,
      longitude: 77.2066,
      role: 'FARMER',
    },
  });
  await syncUserGeo(corridorFarmer.id, 12.6518, 77.2066);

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
    update: {
      razorpayLinkedAccountId: 'acc_sandbox_farmer_demo',
      panMasked: 'ABCDE****F',
      payoutsEnabled: true,
    },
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
      razorpayLinkedAccountId: 'acc_sandbox_farmer_demo',
      panMasked: 'ABCDE****F',
      payoutsEnabled: true,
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

  await prisma.farmerProfile.upsert({
    where: { userId: corridorFarmer.id },
    update: {
      razorpayLinkedAccountId: 'acc_sandbox_farmer_corridor',
      panMasked: 'FGHIJ****K',
      payoutsEnabled: true,
    },
    create: {
      userId: corridorFarmer.id,
      displayName: 'Channapatna Orchards Co',
      preferredLanguage: 'kn',
      village: 'Channapatna',
      district: 'Ramanagara',
      state: 'Karnataka',
      pincode: '562160',
      upiId: 'corridor@okicici',
      bankAccountLast4: '9876',
      ifscCode: 'SBIN0004321',
      razorpayLinkedAccountId: 'acc_sandbox_farmer_corridor',
      panMasked: 'FGHIJ****K',
      payoutsEnabled: true,
      kycProviderRef: 'SANDBOX-SEED-CORRIDOR',
      kycSubmittedAt: new Date(),
      kycReviewedAt: new Date(),
      kycReviewedById: admin.id,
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

  // 10. Corridor Farm, Verified NH275 Corridor Produce, PickupSlots & Sample Traveller Trip
  let corridorFarm = await prisma.farm.findFirst({ where: { ownerId: corridorFarmer.id } });
  if (!corridorFarm) {
    corridorFarm = await prisma.farm.create({
      data: {
        ownerId: corridorFarmer.id,
        name: 'Channapatna Mango & Sapota Highway Outlet',
        address: 'NH-275 By-Pass Exit, Channapatna, Karnataka',
        latitude: 12.6518,
        longitude: 77.2066,
        verificationStatus: 'VERIFIED',
      },
    });
    await syncFarmGeo(corridorFarm.id, 12.6518, 77.2066);
  }

  let corridorMango = await prisma.produce.findFirst({
    where: { supplierId: corridorFarmer.id, crop: 'Mango' },
  });
  if (!corridorMango) {
    corridorMango = await prisma.produce.create({
      data: {
        supplierId: corridorFarmer.id,
        farmId: corridorFarm.id,
        crop: 'Mango',
        quantity: 120,
        unit: 'KG',
        listingTier: 'BOTH',
        minOrderQty: 2,
        maxOrderQty: 50,
        harvestDate: new Date(),
        availableFrom: new Date(Date.now() - 86400_000),
        availableUntil: new Date(Date.now() + 30 * 86400_000),
        location: 'Channapatna NH-275',
        latitude: 12.6518,
        longitude: 77.2066,
        pickupPointName: 'Channapatna Highway Toll Layby',
        pickupInstructions: 'Fresh Alphonso boxes ready by orchard stand',
        pickupLat: 12.6518,
        pickupLng: 77.2066,
        qualityGrade: 'Grade A',
        expectedPrice: 95,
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
    await syncProduceGeo(corridorMango.id, 12.6518, 77.2066, 12.6518, 77.2066);
  }

  let corridorGuava = await prisma.produce.findFirst({
    where: { supplierId: corridorFarmer.id, crop: 'Guava' },
  });
  if (!corridorGuava) {
    corridorGuava = await prisma.produce.create({
      data: {
        supplierId: corridorFarmer.id,
        farmId: corridorFarm.id,
        crop: 'Guava',
        quantity: 80,
        unit: 'KG',
        listingTier: 'RETAIL_SMALL',
        minOrderQty: 2,
        maxOrderQty: 30,
        harvestDate: new Date(),
        availableFrom: new Date(Date.now() - 86400_000),
        availableUntil: new Date(Date.now() + 30 * 86400_000),
        location: 'Maddur Bypass',
        latitude: 12.5842,
        longitude: 77.0449,
        pickupPointName: 'Maddur Tender Coconut Hub',
        pickupInstructions: 'Stop beside highway signpost km 79',
        pickupLat: 12.5842,
        pickupLng: 77.0449,
        qualityGrade: 'Grade A',
        expectedPrice: 55,
        status: 'AVAILABLE',
      },
    });
    await syncProduceGeo(corridorGuava.id, 12.5842, 77.0449, 12.5842, 77.0449);
  }

  // Ensure PickupSlots for next 7 days on primary Ramanagara Tomato + Corridor items
  for (const [prodId, fId] of [
    [produce.id, farm.id],
    [corridorMango.id, corridorFarm.id],
    [corridorGuava.id, corridorFarm.id],
  ] as Array<[string, string]>) {
    const existingSlotCount = await prisma.pickupSlot.count({ where: { produceId: prodId } });
    if (existingSlotCount === 0) {
      const slotsData: Array<{
        produceId: string;
        farmId: string;
        slotStart: Date;
        slotEnd: Date;
        maxBookings: number;
      }> = [];
      const baseDay = new Date();
      baseDay.setUTCHours(0, 0, 0, 0);
      for (let d = 1; d <= 7; d++) {
        const morningStart = new Date(baseDay.getTime() + d * 86400_000 + 7 * 3600_000);
        const morningEnd = new Date(morningStart.getTime() + 3 * 3600_000);
        const eveningStart = new Date(baseDay.getTime() + d * 86400_000 + 15 * 3600_000);
        const eveningEnd = new Date(eveningStart.getTime() + 3 * 3600_000);
        slotsData.push(
          { produceId: prodId, farmId: fId, slotStart: morningStart, slotEnd: morningEnd, maxBookings: 6 },
          { produceId: prodId, farmId: fId, slotStart: eveningStart, slotEnd: eveningEnd, maxBookings: 6 }
        );
      }
      await prisma.pickupSlot.createMany({ data: slotsData });
    }
  }

  // Seed one sample Trip along Bengaluru -> Mandya -> Mysuru (NH275) for traveller@demo.com
  const existingTrip = await prisma.trip.findFirst({ where: { travellerId: traveller.id } });
  if (!existingTrip) {
    const depTime = new Date(Date.now() + 24 * 3600_000);
    const etaTime = new Date(depTime.getTime() + 2.5 * 3600_000);
    const sampleTrip = await prisma.trip.create({
      data: {
        travellerId: traveller.id,
        originName: 'Bengaluru Majestic',
        originLat: 12.9716,
        originLng: 77.5946,
        destinationName: 'Mysuru Suburban Bus Stand',
        destinationLat: 12.2958,
        destinationLng: 76.6394,
        departureTime: depTime,
        estimatedArrivalTime: etaTime,
        vehicleType: 'SUV',
        corridorRadiusKm: 10,
        encodedPolyline: 'mock:bengaluru-mysuru-nh275',
        routeDistanceMeters: 145000,
        routeDurationSeconds: 9000,
        status: 'PLANNED',
      },
    });
    // Realistic NH275 highway corridor LineString: Bengaluru -> Ramanagara -> Channapatna -> Maddur -> Mandya -> Mysuru
    await prisma.$executeRaw`
      UPDATE "Trip"
      SET "routeGeo" = ST_GeomFromText(
        'LINESTRING(77.5946 12.9716, 77.2810 12.7150, 77.2066 12.6518, 77.0449 12.5842, 76.8951 12.5218, 76.6394 12.2958)',
        4326
      )::geography
      WHERE "id" = ${sampleTrip.id}
    `;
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
