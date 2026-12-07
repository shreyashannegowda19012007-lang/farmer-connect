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

  // Phase 5: Default Notification Preferences for all 8 demo users
  const allDemoUsers = [
    farmer,
    farmerPending,
    farmerUnverified,
    traveller,
    corridorFarmer,
    fpo,
    buyer,
    admin,
  ];
  for (const demoUser of allDemoUsers) {
    await prisma.notificationPreference.upsert({
      where: { userId: demoUser.id },
      update: {},
      create: {
        userId: demoUser.id,
        pushEnabled: true,
        smsEnabled: true,
        whatsappEnabled: true,
        emailEnabled: true,
      },
    });
  }

  // Phase 5: Historical completed DELIVERED Papaya order + TRANSFERRED payout + 5-star verified Review
  let papayaProduce = await prisma.produce.findFirst({
    where: { supplierId: corridorFarmer.id, crop: 'Papaya' },
  });
  if (!papayaProduce) {
    papayaProduce = await prisma.produce.create({
      data: {
        supplierId: corridorFarmer.id,
        farmId: corridorFarm.id,
        crop: 'Papaya',
        quantity: 0,
        unit: 'KG',
        listingTier: 'BULK_WHOLESALE',
        minOrderQty: 10,
        maxOrderQty: 50,
        harvestDate: new Date(Date.now() - 10 * 86400_000),
        location: 'Channapatna, Karnataka',
        latitude: 12.6518,
        longitude: 77.2066,
        qualityGrade: 'Grade A',
        expectedPrice: 40,
        status: 'SOLD',
      },
    });
    await syncProduceGeo(papayaProduce.id, 12.6518, 77.2066, 12.6518, 77.2066);
  }

  let papayaOrder = await prisma.order.findFirst({
    where: { produceId: papayaProduce.id, buyerId: buyer.id },
  });
  if (!papayaOrder) {
    papayaOrder = await prisma.order.create({
      data: {
        produceId: papayaProduce.id,
        buyerId: buyer.id,
        supplierId: corridorFarmer.id,
        agreedQuantity: 50,
        agreedPrice: 40,
        status: 'DELIVERED',
        events: {
          create: [
            { status: 'PENDING', description: 'Historical Papaya order placed', location: 'Bengaluru' },
            { status: 'CONFIRMED', description: 'Confirmed by Channapatna Orchards', location: 'Channapatna' },
            { status: 'DELIVERED', description: 'Delivered in full', location: 'Bengaluru' },
          ],
        },
      },
    });

    const papayaGross = 200000; // Rs 2,000.00
    const papayaFee = 4000; // 2%
    const papayaGst = 720; // 18% of fee
    const papayaNet = papayaGross - papayaFee - papayaGst;

    const papayaPayment = await prisma.payment.create({
      data: {
        orderId: papayaOrder.id,
        buyerId: buyer.id,
        amount: papayaGross,
        grossAmountPaise: papayaGross,
        platformFeePaise: papayaFee,
        gstOnFeePaise: papayaGst,
        netFarmerPayoutPaise: papayaNet,
        currency: 'INR',
        status: 'CAPTURED',
        provider: 'mock',
        idempotencyKey: 'seed-papaya-payment-v5',
        providerOrderId: 'order_seed_papaya_v5',
        providerPaymentId: 'pay_seed_papaya_v5',
        providerTxId: 'pay_seed_papaya_v5',
      },
    });

    await prisma.escrowLedger.createMany({
      data: [
        {
          orderId: papayaOrder.id,
          paymentId: papayaPayment.id,
          buyerId: buyer.id,
          supplierId: corridorFarmer.id,
          entryType: 'ESCROW_LOCKED',
          amount: papayaGross,
          currency: 'INR',
          direction: 'CREDIT',
          idempotencyKey: 'seed-papaya-escrow-lock-v5',
          description: 'Seeded historical Papaya escrow lock',
        },
        {
          orderId: papayaOrder.id,
          paymentId: papayaPayment.id,
          buyerId: buyer.id,
          supplierId: corridorFarmer.id,
          entryType: 'ESCROW_RELEASED',
          amount: papayaGross,
          currency: 'INR',
          direction: 'DEBIT',
          idempotencyKey: 'seed-papaya-escrow-release-v5',
          description: 'Seeded historical Papaya escrow release',
        },
      ],
    });

    await prisma.farmerPayout.create({
      data: {
        orderId: papayaOrder.id,
        paymentId: papayaPayment.id,
        farmerId: corridorFarmer.id,
        idempotencyKey: `payout-order-${papayaOrder.id}`,
        grossAmountPaise: papayaGross,
        platformFeePaise: papayaFee,
        gstOnFeePaise: papayaGst,
        netPayoutPaise: papayaNet,
        status: 'TRANSFERRED',
        providerTransferId: 'trf_seed_papaya_v5',
        scheduledFor: new Date(Date.now() - 8 * 86400_000),
        transferredAt: new Date(Date.now() - 7 * 86400_000),
      },
    });
  }

  const existingPapayaReview = await prisma.review.findUnique({
    where: { orderId_reviewerId: { orderId: papayaOrder.id, reviewerId: buyer.id } },
  });
  if (!existingPapayaReview) {
    await prisma.review.create({
      data: {
        orderId: papayaOrder.id,
        reviewerId: buyer.id,
        revieweeId: corridorFarmer.id,
        produceId: papayaProduce.id,
        rating: 5,
        comment: 'Fresh farm papayas delivered on schedule with zero bruising.',
        tags: ['fresh_produce', 'on_time', 'accurate_weight'],
      },
    });
    const ratingAgg = await prisma.review.aggregate({
      where: { revieweeId: corridorFarmer.id, isHidden: false },
      _avg: { rating: true },
      _count: { rating: true },
    });
    await prisma.user.update({
      where: { id: corridorFarmer.id },
      data: {
        averageRating: Number((ratingAgg._avg.rating ?? 5).toFixed(2)),
        ratingCount: ratingAgg._count.rating,
      },
    });
  }

  // Phase 5: Sample OPEN Dispute on a delivered Banana order with payout ON_HOLD
  let watermelonProduce = await prisma.produce.findFirst({
    where: { supplierId: corridorFarmer.id, crop: 'Watermelon' },
  });
  if (!watermelonProduce) {
    watermelonProduce = await prisma.produce.create({
      data: {
        supplierId: corridorFarmer.id,
        farmId: corridorFarm.id,
        crop: 'Watermelon',
        quantity: 0,
        unit: 'KG',
        listingTier: 'BULK_WHOLESALE',
        minOrderQty: 10,
        maxOrderQty: 40,
        harvestDate: new Date(Date.now() - 5 * 86400_000),
        location: 'Channapatna, Karnataka',
        latitude: 12.6518,
        longitude: 77.2066,
        qualityGrade: 'Grade A',
        expectedPrice: 25,
        status: 'SOLD',
      },
    });
    await syncProduceGeo(watermelonProduce.id, 12.6518, 77.2066, 12.6518, 77.2066);
  }

  let watermelonOrder = await prisma.order.findFirst({
    where: { produceId: watermelonProduce.id, buyerId: buyer.id },
  });
  if (!watermelonOrder) {
    watermelonOrder = await prisma.order.create({
      data: {
        produceId: watermelonProduce.id,
        buyerId: buyer.id,
        supplierId: corridorFarmer.id,
        agreedQuantity: 40,
        agreedPrice: 25,
        status: 'DELIVERED',
        events: {
          create: [
            { status: 'PENDING', description: 'Watermelon order placed', location: 'Bengaluru' },
            { status: 'CONFIRMED', description: 'Confirmed by orchard', location: 'Channapatna' },
            { status: 'DELIVERED', description: 'Delivered with crate bruising claim', location: 'Bengaluru' },
          ],
        },
      },
    });

    const wmGross = 100000; // Rs 1,000.00
    const wmFee = 2000;
    const wmGst = 360;
    const wmNet = wmGross - wmFee - wmGst;

    const wmPayment = await prisma.payment.create({
      data: {
        orderId: watermelonOrder.id,
        buyerId: buyer.id,
        amount: wmGross,
        grossAmountPaise: wmGross,
        platformFeePaise: wmFee,
        gstOnFeePaise: wmGst,
        netFarmerPayoutPaise: wmNet,
        currency: 'INR',
        status: 'CAPTURED',
        provider: 'mock',
        idempotencyKey: 'seed-watermelon-payment-v5',
        providerOrderId: 'order_seed_wm_v5',
        providerPaymentId: 'pay_seed_wm_v5',
        providerTxId: 'pay_seed_wm_v5',
      },
    });

    await prisma.escrowLedger.createMany({
      data: [
        {
          orderId: watermelonOrder.id,
          paymentId: wmPayment.id,
          buyerId: buyer.id,
          supplierId: corridorFarmer.id,
          entryType: 'ESCROW_LOCKED',
          amount: wmGross,
          currency: 'INR',
          direction: 'CREDIT',
          idempotencyKey: 'seed-wm-escrow-lock-v5',
          description: 'Seeded Watermelon escrow lock',
        },
        {
          orderId: watermelonOrder.id,
          paymentId: wmPayment.id,
          buyerId: buyer.id,
          supplierId: corridorFarmer.id,
          entryType: 'ESCROW_RELEASED',
          amount: wmGross,
          currency: 'INR',
          direction: 'DEBIT',
          idempotencyKey: 'seed-wm-escrow-release-v5',
          description: 'Seeded Watermelon escrow release prior to dispute hold',
        },
      ],
    });

    await prisma.farmerPayout.create({
      data: {
        orderId: watermelonOrder.id,
        paymentId: wmPayment.id,
        farmerId: corridorFarmer.id,
        idempotencyKey: `payout-order-${watermelonOrder.id}`,
        grossAmountPaise: wmGross,
        platformFeePaise: wmFee,
        gstOnFeePaise: wmGst,
        netPayoutPaise: wmNet,
        status: 'ON_HOLD',
        failureReason: 'Payout held automatically by Dispute DSP-2026-00001',
        scheduledFor: new Date(),
      },
    });
  }

  const existingSeedDispute = await prisma.dispute.findFirst({
    where: { orderId: watermelonOrder.id },
  });
  if (!existingSeedDispute) {
    await prisma.$executeRaw`SELECT setval('dispute_code_seq', 1, true)`;
    await prisma.dispute.create({
      data: {
        disputeCode: 'DSP-2026-00001',
        orderId: watermelonOrder.id,
        raisedById: buyer.id,
        againstUserId: corridorFarmer.id,
        reason: 'QUALITY_MISMATCH',
        status: 'OPEN',
        description: 'Four crates in the bottom stack had transit splitting; requesting 50% quality refund.',
        requestedRefundPaise: 50000,
        timeline: {
          create: [
            {
              actorId: buyer.id,
              actorRole: 'BUYER',
              eventType: 'DISPUTE_OPENED',
              note: 'Buyer raised quality mismatch claim with crate inspection request.',
              isInternal: false,
            },
            {
              actorId: null,
              actorRole: 'ADMIN',
              eventType: 'PAYOUT_HELD',
              note: 'FarmerPayout automatically moved to ON_HOLD pending dispute resolution.',
              isInternal: false,
            },
          ],
        },
      },
    });
  }

  // Phase 5: Sample OPEN Support Ticket
  const existingTicket = await prisma.supportTicket.findFirst({
    where: { userId: buyer.id, ticketCode: 'SUP-2026-00001' },
  });
  if (!existingTicket) {
    await prisma.$executeRaw`SELECT setval('support_ticket_seq', 1, true)`;
    await prisma.supportTicket.create({
      data: {
        ticketCode: 'SUP-2026-00001',
        userId: buyer.id,
        orderId: watermelonOrder.id,
        subject: 'Requesting inspection photo review for DSP-2026-00001',
        category: 'DISPUTE_SUPPORT',
        priority: 'HIGH',
        status: 'OPEN',
        messages: {
          create: [
            {
              senderId: buyer.id,
              body: 'Hello support team, could an operator review the crate condition for our Watermelon order?',
              isInternalNote: false,
            },
          ],
        },
      },
    });
  }

  // Phase 6: Seed Bengaluru-Mysuru NH275 Pilot Corridor, Feature Flags, Beta Invites & 7-Day Snapshots
  const nh275Corridor = await prisma.pilotCorridor.upsert({
    where: { code: 'BLR_MYS_NH275' },
    update: {
      cityOrigin: 'Bengaluru',
      cityDestination: 'Mysuru',
      state: 'Karnataka',
      highwayCode: 'NH275',
    },
    create: {
      code: 'BLR_MYS_NH275',
      name: 'Bengaluru–Mysuru NH275 Pilot Corridor',
      cityOrigin: 'Bengaluru',
      cityDestination: 'Mysuru',
      state: 'Karnataka',
      highwayCode: 'NH275',
      stage: 'OPEN_CORRIDOR',
      defaultMapsProvider: 'MOCK',
      centerLat: 12.6518,
      centerLng: 77.2066,
      corridorRadiusKm: 15,
      payoutSlaHours: 24,
      targetVerifiedFarmers: 50,
      targetMonthlyBookings: 1000,
      targetPickupCompletionBps: 8500,
      targetPaymentSuccessBps: 9500,
      targetPayoutSlaBps: 9800,
      targetAppRating: 4.0,
      isActive: true,
      launchedAt: new Date(Date.now() - 30 * 86400_000),
    },
  });

  await prisma.pilotCorridor.upsert({
    where: { code: 'BLR_TMK_NH48' },
    update: {},
    create: {
      code: 'BLR_TMK_NH48',
      name: 'Bengaluru–Tumakuru NH48 Growth Corridor',
      cityOrigin: 'Bengaluru',
      cityDestination: 'Tumakuru',
      state: 'Karnataka',
      highwayCode: 'NH48',
      stage: 'OPEN_CORRIDOR',
      defaultMapsProvider: 'MOCK',
      centerLat: 13.1547,
      centerLng: 77.356,
      corridorRadiusKm: 45,
      payoutSlaHours: 24,
      targetVerifiedFarmers: 75,
      targetMonthlyBookings: 1500,
      targetPickupCompletionBps: 8500,
      targetPaymentSuccessBps: 9500,
      targetPayoutSlaBps: 9800,
      targetAppRating: 4.0,
      isActive: true,
      launchedAt: new Date(Date.now() - 10 * 86400_000),
    },
  });

  await prisma.pilotCorridor.upsert({
    where: { code: 'PUN_MUM_EXP' },
    update: {},
    create: {
      code: 'PUN_MUM_EXP',
      name: 'Pune–Mumbai Expressway Corridor',
      cityOrigin: 'Pune',
      cityDestination: 'Mumbai',
      state: 'Maharashtra',
      highwayCode: 'NH48-EXP',
      stage: 'CLOSED_BETA',
      defaultMapsProvider: 'MOCK',
      centerLat: 18.7557,
      centerLng: 73.4091,
      corridorRadiusKm: 40,
      payoutSlaHours: 24,
      targetVerifiedFarmers: 100,
      targetMonthlyBookings: 2000,
      targetPickupCompletionBps: 8500,
      targetPaymentSuccessBps: 9500,
      targetPayoutSlaBps: 9800,
      targetAppRating: 4.0,
      isActive: true,
    },
  });

  for (const invite of [
    { code: 'NH275-FARMER-BETA', allowedRole: 'FARMER' as const, maxUses: 50 },
    { code: 'NH275-TRAVELLER-BETA', allowedRole: 'TRAVELLER' as const, maxUses: 100 },
  ]) {
    await prisma.betaInviteCode.upsert({
      where: { code: invite.code },
      update: {},
      create: {
        corridorId: nh275Corridor.id,
        code: invite.code,
        allowedRole: invite.allowedRole,
        maxUses: invite.maxUses,
        createdById: admin.id,
        isActive: true,
      },
    });
  }

  for (const flag of [
    {
      key: 'closed_beta_invite_required',
      enabled: false,
      description: 'Require a valid BetaInviteCode during registration and OTP onboarding',
    },
    {
      key: 'enable_route_pickup',
      enabled: true,
      description: 'Enable Bengaluru-Mysuru NH275 highway route pickup search and reservations',
    },
    {
      key: 'enable_masked_calling',
      enabled: true,
      description: 'Allow virtual number bridge calling inside active order chats',
    },
    {
      key: 'enable_auto_payout_worker',
      enabled: true,
      description: 'Automatically schedule and transfer farmer payouts after handover confirmation',
    },
    {
      key: 'active_maps_provider',
      enabled: true,
      description: 'Runtime pluggable directions provider selection (MOCK | GOOGLE | MAPBOX | OLA_MAPS | OSRM)',
    },
  ]) {
    await prisma.featureFlag.upsert({
      where: { key: flag.key },
      update: {},
      create: {
        key: flag.key,
        enabled: flag.enabled,
        description: flag.description,
        rolloutPercent: 100,
        metadata: flag.key === 'active_maps_provider' ? { provider: 'MOCK' } : undefined,
        updatedById: admin.id,
      },
    });
  }

  const todayMidnightUtc = new Date();
  todayMidnightUtc.setUTCHours(0, 0, 0, 0);
  for (let daysAgo = 7; daysAgo >= 1; daysAgo--) {
    const snapDate = new Date(todayMidnightUtc.getTime() - daysAgo * 86400_000);
    await prisma.pilotDailyMetricSnapshot.upsert({
      where: {
        corridorId_snapshotDate: { corridorId: nh275Corridor.id, snapshotDate: snapDate },
      },
      update: {},
      create: {
        corridorId: nh275Corridor.id,
        snapshotDate: snapDate,
        activeVerifiedFarmers: 8 - Math.floor(daysAgo / 3),
        bookingsCount30d: 18 + (7 - daysAgo) * 3,
        pickupCompletedCount: 14 + (7 - daysAgo) * 2,
        pickupEligibleCount: 16 + (7 - daysAgo) * 2,
        pickupCompletionRateBps: 8800,
        noShowCount: 1,
        noShowRateBps: 500,
        paymentSucceededCount: 16 + (7 - daysAgo) * 2,
        paymentAttemptedCount: 17 + (7 - daysAgo) * 2,
        paymentSuccessRateBps: 9412,
        payoutOnTimeCount: 14 + (7 - daysAgo) * 2,
        payoutTotalCount: 14 + (7 - daysAgo) * 2,
        payoutSlaRateBps: 10000,
        averageAppRating: 4.6,
        openSupportTickets: 1,
        openDisputes: 1,
        gmvPaise: BigInt(1200000 + (7 - daysAgo) * 150000),
        platformRevenuePaise: BigInt(60000 + (7 - daysAgo) * 7500),
        refundedPaise: BigInt(0),
        allTargetsMet: false,
      },
    });
  }

  // Phase 7: Seed 60 days of Karnataka regional MarketPricePoint time-series
  const existingPriceCount = await prisma.marketPricePoint.count({
    where: { source: 'SEEDED_HISTORY' },
  });
  if (existingPriceCount === 0) {
    const cropBaselines: Array<{
      crop: string;
      basePaise: number;
      trendPerDayPaise: number;
      baseVolKg: number;
    }> = [
      { crop: 'Tomato', basePaise: 2600, trendPerDayPaise: 8, baseVolKg: 420 },
      { crop: 'Onion', basePaise: 2450, trendPerDayPaise: 5, baseVolKg: 540 },
      { crop: 'Potato', basePaise: 2150, trendPerDayPaise: 4, baseVolKg: 610 },
      { crop: 'Mango', basePaise: 7800, trendPerDayPaise: 12, baseVolKg: 280 },
      { crop: 'Guava', basePaise: 4400, trendPerDayPaise: 6, baseVolKg: 210 },
      { crop: 'Papaya', basePaise: 3100, trendPerDayPaise: 5, baseVolKg: 240 },
      { crop: 'Watermelon', basePaise: 1950, trendPerDayPaise: 4, baseVolKg: 460 },
    ];
    const regionMultipliers: Array<{ region: string; mult: number; corridor: string | null }> = [
      { region: 'Bengaluru', mult: 1.08, corridor: 'BLR_MYS_NH275' },
      { region: 'Mandya', mult: 0.96, corridor: 'BLR_MYS_NH275' },
      { region: 'Mysuru', mult: 1.02, corridor: 'BLR_MYS_NH275' },
      { region: 'Hubballi', mult: 0.94, corridor: null },
    ];

    const priceRows: Array<{
      crop: string;
      grade: string;
      region: string;
      corridorCode: string | null;
      pricePaisePerKg: number;
      volumeKg: number;
      source: string;
      recordedDate: Date;
    }> = [];

    for (let d = 59; d >= 0; d--) {
      const recDate = new Date(todayMidnightUtc.getTime() - d * 86400_000);
      const dayIndex = 59 - d;
      const dow = recDate.getUTCDay();
      const weekendBoost = dow === 0 || dow === 6 ? 1.14 : dow === 5 ? 1.07 : 1.0;

      for (const cb of cropBaselines) {
        const wave = Math.sin((dayIndex * Math.PI) / 7) * 0.04;
        for (const reg of regionMultipliers) {
          const price = Math.round(
            (cb.basePaise + cb.trendPerDayPaise * dayIndex) * reg.mult * (1 + wave)
          );
          const vol = Math.round(cb.baseVolKg * weekendBoost * (1 + Math.cos(dayIndex / 5) * 0.08));
          priceRows.push({
            crop: cb.crop,
            grade: 'A',
            region: reg.region,
            corridorCode: reg.corridor,
            pricePaisePerKg: Math.max(500, price),
            volumeKg: Math.max(50, vol),
            source: 'SEEDED_HISTORY',
            recordedDate: recDate,
          });
        }
      }
    }

    await prisma.marketPricePoint.createMany({ data: priceRows });
  }

  // Phase 7: Backfill baseline funnel AnalyticsEvent rows for telemetry dashboards
  const baselineEventsCount = await prisma.analyticsEvent.count({
    where: { eventName: { in: ['signup_completed', 'trip_created', 'payment_captured', 'handover_completed'] } },
  });
  if (baselineEventsCount === 0) {
    const baselineEvents = [
      { eventName: 'signup_completed', role: 'FARMER' as const, userId: farmer.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'kyc_submitted', role: 'FARMER' as const, userId: farmer.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'kyc_approved', role: 'FARMER' as const, userId: farmer.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'produce_listed', role: 'FARMER' as const, userId: farmer.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'order_completed', role: 'FARMER' as const, userId: farmer.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'trip_created', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'corridor_searched', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'cart_reserved', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'booking_checked_out', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'payment_captured', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
      { eventName: 'handover_completed', role: 'TRAVELLER' as const, userId: traveller.id, corridorCode: 'BLR_MYS_NH275' },
    ];
    await prisma.analyticsEvent.createMany({ data: baselineEvents });
  }

  // Phase 8: Expansion corridor produce (BLR_TMK_NH48), volume tiers, B2B Standing Order & Logistics Shipment
  let tumakuruOnion = await prisma.produce.findFirst({
    where: { supplierId: corridorFarmer.id, crop: 'Onion', location: 'Tumakuru NH48 Hub' },
  });
  if (!tumakuruOnion) {
    tumakuruOnion = await prisma.produce.create({
      data: {
        supplierId: corridorFarmer.id,
        farmId: corridorFarm.id,
        crop: 'Onion',
        quantity: 2500,
        unit: 'KG',
        listingTier: 'BOTH',
        minOrderQty: 5,
        maxOrderQty: 1500,
        harvestDate: new Date(Date.now() + 86400_000),
        availableFrom: new Date(Date.now() - 3600_000),
        availableUntil: new Date(Date.now() + 14 * 86400_000),
        location: 'Tumakuru NH48 Hub',
        latitude: 13.3379,
        longitude: 77.1173,
        pickupPointName: 'Tumakuru NH48 Agro Point',
        pickupInstructions: 'Toll plaza exit bay 2 · early morning dispatch.',
        pickupLat: 13.3379,
        pickupLng: 77.1173,
        qualityGrade: 'Grade A',
        expectedPrice: 28,
        bulkDiscountTiers: [
          { minQty: 100, discountBps: 500 },
          { minQty: 500, discountBps: 1000 },
        ],
        status: 'AVAILABLE',
      },
    });
    await syncProduceGeo(tumakuruOnion.id, 13.3379, 77.1173, 13.3379, 77.1173);
  }

  const existingStandingOrder = await prisma.b2bStandingOrder.findFirst({
    where: { buyerId: buyer.id, supplierId: corridorFarmer.id, crop: 'Onion' },
  });
  if (!existingStandingOrder) {
    await prisma.b2bStandingOrder.create({
      data: {
        buyerId: buyer.id,
        supplierId: corridorFarmer.id,
        produceId: tumakuruOnion.id,
        crop: 'Onion',
        qualityGrade: 'Grade A',
        quantityPerCycle: 120,
        maxPricePaisePerKg: 3500,
        cadence: 'WEEKLY',
        deliveryLocation: 'Bengaluru Yeshwantpur APMC',
        corridorCode: 'BLR_TMK_NH48',
        status: 'ACTIVE',
        nextRunAt: new Date(Date.now() + 3 * 86400_000),
        totalCyclesExecuted: 1,
        lastRunAt: new Date(Date.now() - 4 * 86400_000),
      },
    });
  }

  const existingPapayaShipment = await prisma.logisticsShipment.findUnique({
    where: { orderId: papayaOrder.id },
  });
  if (!existingPapayaShipment) {
    const shipment = await prisma.logisticsShipment.create({
      data: {
        orderId: papayaOrder.id,
        provider: 'MOCK',
        externalTrackingId: 'MOCK-TRK-PAPAYA-NH275',
        awbNumber: 'FC-NH275-8801',
        driverName: 'Ravi Kumar (Partner)',
        vehicleNumber: 'KA-01-HG-4421',
        maskedDriverPhone: '+91-XXXX-9921',
        status: 'DELIVERED',
        currentLat: 12.9716,
        currentLng: 77.5946,
        etaMinutes: 0,
        lastPingAt: new Date(Date.now() - 7 * 86400_000),
        deliveredAt: new Date(Date.now() - 7 * 86400_000),
        pings: {
          create: [
            {
              latitude: 12.6518,
              longitude: 77.2066,
              speedKmh: 48,
              headingDeg: 62,
              status: 'PICKED_UP',
              recordedAt: new Date(Date.now() - 7 * 86400_000 - 3600_000),
            },
            {
              latitude: 12.9716,
              longitude: 77.5946,
              speedKmh: 0,
              headingDeg: 0,
              status: 'DELIVERED',
              recordedAt: new Date(Date.now() - 7 * 86400_000),
            },
          ],
        },
      },
    });
    await prisma.$executeRaw`
      UPDATE "LogisticsShipment"
      SET "currentGeo" = ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography
      WHERE "id" = ${shipment.id}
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
