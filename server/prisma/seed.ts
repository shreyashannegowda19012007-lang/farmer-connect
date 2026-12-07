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

async function syncProduceGeo(id: string, lat: number, lng: number) {
  await prisma.$executeRaw`
    UPDATE "Produce"
    SET "locationGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "id" = ${id}
  `;
}

async function main() {
  console.log('Starting seed...');

  // Development-only password for seeded demo users: password123
  const passwordHash = await bcrypt.hash('password123', 10);

  // Karnataka / India reference coordinates
  const coords = {
    farmer: { lat: 13.1362, lng: 78.1291 },   // Kolar, Karnataka
    fpo: { lat: 15.3647, lng: 75.1240 },      // Hubballi, Karnataka
    buyer: { lat: 12.9716, lng: 77.5946 },    // Bengaluru, Karnataka
    admin: { lat: 28.6139, lng: 77.2090 },    // New Delhi
    mysuru: { lat: 12.2958, lng: 76.6394 },   // Mysuru, Karnataka
  };

  const farmer = await prisma.user.upsert({
    where: { email: 'farmer@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543210',
      phoneVerified: true,
      latitude: coords.farmer.lat,
      longitude: coords.farmer.lng,
    },
    create: {
      email: 'farmer@demo.com',
      passwordHash,
      phone: '+919876543210',
      phoneVerified: true,
      name: 'Demo Farmer',
      location: 'Kolar, Karnataka',
      latitude: coords.farmer.lat,
      longitude: coords.farmer.lng,
      role: 'FARMER',
    },
  });
  await syncUserGeo(farmer.id, coords.farmer.lat, coords.farmer.lng);

  const fpo = await prisma.user.upsert({
    where: { email: 'fpo@demo.com' },
    update: {
      passwordHash,
      phone: '+919876543211',
      phoneVerified: true,
      latitude: coords.fpo.lat,
      longitude: coords.fpo.lng,
    },
    create: {
      email: 'fpo@demo.com',
      passwordHash,
      phone: '+919876543211',
      phoneVerified: true,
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
      latitude: coords.admin.lat,
      longitude: coords.admin.lng,
    },
    create: {
      email: 'admin@demo.com',
      passwordHash,
      phone: '+919876543213',
      phoneVerified: true,
      name: 'Demo Admin',
      location: 'Delhi',
      latitude: coords.admin.lat,
      longitude: coords.admin.lng,
      role: 'ADMIN',
    },
  });
  await syncUserGeo(admin.id, coords.admin.lat, coords.admin.lng);

  console.log('Users seeded');

  // Seed Farm for Demo Farmer
  let farm = await prisma.farm.findFirst({ where: { ownerId: farmer.id } });
  if (!farm) {
    farm = await prisma.farm.create({
      data: {
        ownerId: farmer.id,
        name: 'Kolar Green Valley Farm',
        address: 'NH-75 Corridor, Kolar, Karnataka',
        latitude: coords.farmer.lat,
        longitude: coords.farmer.lng,
        verificationStatus: 'VERIFIED',
      },
    });
    await syncFarmGeo(farm.id, coords.farmer.lat, coords.farmer.lng);
    console.log('Farm seeded');
  }

  // Seed produce (500 kg remaining available from an initial 1000 kg harvest after the 500 kg confirmed order below)
  let produce = await prisma.produce.findFirst({ where: { supplierId: farmer.id } });
  if (!produce) {
    produce = await prisma.produce.create({
      data: {
        supplierId: farmer.id,
        farmId: farm.id,
        crop: 'Tomato',
        quantity: 500,
        harvestDate: new Date('2026-09-12T00:00:00Z'),
        location: 'Karnataka',
        latitude: coords.farmer.lat,
        longitude: coords.farmer.lng,
        qualityGrade: 'Grade A',
        expectedPrice: 29,
        status: 'AVAILABLE',
      },
    });
    await syncProduceGeo(produce.id, coords.farmer.lat, coords.farmer.lng);
    console.log('Produce seeded');
  }

  // Seed open requirement (500 kg remaining open from an initial 1000 kg requirement)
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

  // Seed confirmed order for the already-allocated 500 kg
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
            }
          ]
        }
      },
    });
    console.log('Order seeded');
  }

  console.log('Seed completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
