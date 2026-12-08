import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import jwt from 'jsonwebtoken';
import { OrderStatus, Role, VerificationStatus } from '@prisma/client';
import { ENV } from '../src/config/env';
import { prisma } from '../src/infra/prisma';
import { closeRedis, resetRedisTestCounters } from '../src/infra/redis';

const LOAD_PORT = 3911;
const BASE_URL = `http://127.0.0.1:${LOAD_PORT}`;

function percentile(sortedMs: number[], p: number): number {
  if (sortedMs.length === 0) return 0;
  const idx = Math.min(sortedMs.length - 1, Math.max(0, Math.ceil((p / 100) * sortedMs.length) - 1));
  return Number(sortedMs[idx].toFixed(2));
}

async function waitForServerReady(url: string, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${url}/api/health/ready`);
      if (resp.ok) return;
    } catch {
      // Server booting
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Compiled server did not become ready within timeout');
}

async function timedFetch(url: string, init?: RequestInit) {
  const start = performance.now();
  const resp = await fetch(url, init);
  const body = await resp.json().catch(() => null);
  const elapsedMs = performance.now() - start;
  return { status: resp.status, body, elapsedMs };
}

async function main() {
  const distEntry = path.resolve(__dirname, '../dist/index.js');
  if (!fs.existsSync(distEntry)) {
    throw new Error('Compiled server dist/index.js not found. Run npm run build first.');
  }

  const secret = ENV.JWT_SECRET || process.env.JWT_SECRET!;
  const webhookSecret = ENV.RAZORPAY_WEBHOOK_SECRET || 'dev-razorpay-webhook-secret-local';

  // Boot the actual compiled Express + Socket.IO server against live PostgreSQL + Redis
  const serverProc = spawn('node', [distEntry], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(LOAD_PORT),
      DISABLE_WORKERS: 'true',
      PAYMENT_PROVIDER: 'mock',
      RAZORPAY_MODE: 'test',
      CORS_ORIGINS: `http://127.0.0.1:${LOAD_PORT},http://localhost:5173`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const createdUserIds: string[] = [];
  const createdProduceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdWebhookEventIds: string[] = [];
  const createdReconIds: string[] = [];
  const testPhone = `+919099${String(Date.now()).slice(-6)}`;

  try {
    await waitForServerReady(BASE_URL);
    await resetRedisTestCounters('lock:');
    await resetRedisTestCounters('otp:');

    const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const admin = await prisma.user.findFirst({ where: { email: 'admin@demo.com' } });
    if (!admin) throw new Error('Seeded admin missing; run npm run seed first');
    const adminToken = jwt.sign({ userId: admin.id }, secret, { algorithm: 'HS256', expiresIn: '30m' });

    const farmer = await prisma.user.create({
      data: {
        email: `load-farmer-${suffix}@test.com`,
        name: 'LoadTest Corridor Farmer',
        role: Role.FARMER,
        location: 'Channapatna, Karnataka',
        latitude: 12.6518,
        longitude: 77.2066,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    createdUserIds.push(farmer.id);

    const flashProduce = await prisma.produce.create({
      data: {
        supplierId: farmer.id,
        crop: 'LoadTestMango',
        quantity: 20, // Exactly 4 x 5 kg slots available!
        unit: 'KG',
        listingTier: 'BOTH',
        minOrderQty: 1,
        maxOrderQty: 10,
        harvestDate: new Date(),
        location: 'Channapatna NH275',
        latitude: 12.6518,
        longitude: 77.2066,
        pickupLat: 12.6518,
        pickupLng: 77.2066,
        qualityGrade: 'Grade A',
        expectedPrice: 80,
        status: 'AVAILABLE',
      },
    });
    createdProduceIds.push(flashProduce.id);
    await prisma.$executeRaw`
      UPDATE "Produce"
      SET "locationGeo" = ST_SetSRID(ST_MakePoint(77.2066, 12.6518), 4326)::geography,
          "pickupGeo" = ST_SetSRID(ST_MakePoint(77.2066, 12.6518), 4326)::geography
      WHERE "id" = ${flashProduce.id}
    `;

    // Create 25 concurrent Travellers for flash-sale contention
    const contenders: Array<{ id: string; token: string }> = [];
    for (let i = 0; i < 25; i++) {
      const u = await prisma.user.create({
        data: {
          email: `load-trav-${suffix}-${i}@test.com`,
          name: `Load Traveller ${i}`,
          role: Role.TRAVELLER,
          phoneVerified: true,
        },
      });
      createdUserIds.push(u.id);
      contenders.push({
        id: u.id,
        token: jwt.sign({ userId: u.id }, secret, { algorithm: 'HS256', expiresIn: '30m' }),
      });
    }

    // Scenario 1: 100 Concurrent Corridor Search & Nearby Geo Burst (50 corridor-search + 50 nearby)
    // Warm the Redis route cache and DB connection pool before burst measurement
    for (let w = 0; w < 3; w++) {
      await Promise.all([
        timedFetch(`${BASE_URL}/api/geo/corridor-search`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${contenders[0].token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            originLat: 12.9716,
            originLng: 77.5946,
            destinationLat: 12.2958,
            destinationLng: 76.6394,
            corridorRadiusKm: 15,
          }),
        }),
        timedFetch(`${BASE_URL}/api/produce/nearby?lat=12.6518&lng=77.2066&radiusKm=50`, {
          headers: { Authorization: `Bearer ${contenders[0].token}` },
        }),
      ]);
    }

    const geoPromises = Array.from({ length: 100 }, (_, i) => {
      if (i % 2 === 0) {
        return timedFetch(`${BASE_URL}/api/geo/corridor-search`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${contenders[i % 25].token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            originLat: 12.9716,
            originLng: 77.5946,
            destinationLat: 12.2958,
            destinationLng: 76.6394,
            corridorRadiusKm: 15,
          }),
        });
      }
      return timedFetch(
        `${BASE_URL}/api/produce/nearby?lat=12.6518&lng=77.2066&radiusKm=50`,
        {
          headers: { Authorization: `Bearer ${contenders[i % 25].token}` },
        }
      );
    });

    const geoResults = await Promise.all(geoPromises);
    const geo5xx = geoResults.filter(r => r.status >= 500).length;
    const geoNon200 = geoResults.filter(r => r.status !== 200).length;
    const geoLatencies = geoResults.map(r => r.elapsedMs).sort((a, b) => a - b);
    const geoP50 = percentile(geoLatencies, 50);
    const geoP95 = percentile(geoLatencies, 95);
    const geoP99 = percentile(geoLatencies, 99);

    if (geo5xx > 0 || geoNon200 > 0) {
      throw new Error(`Scenario 1 failed: geo5xx=${geo5xx}, geoNon200=${geoNon200}`);
    }
    if (geoP95 >= 300) {
      throw new Error(`Scenario 1 failed SLA: p95=${geoP95}ms >= 300ms`);
    }

    // Scenario 2: 25 Concurrent Travellers racing for 20 kg (5 kg each -> exact 4 x 201 + 21 x 409)
    const reserveResults = await Promise.all(
      contenders.map(t =>
        timedFetch(`${BASE_URL}/api/cart/reserve`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${t.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            items: [{ produceId: flashProduce.id, quantity: 5 }],
            ttlMinutes: 15,
          }),
        })
      )
    );

    const res201 = reserveResults.filter(r => r.status === 201).length;
    const res409 = reserveResults.filter(r => r.status === 409).length;
    const res5xx = reserveResults.filter(r => r.status >= 500).length;
    const resInsuff = reserveResults.filter(
      r => r.status === 409 && /insufficient/i.test(String(r.body?.message || ''))
    ).length;

    const reservedSumAgg = await prisma.stockReservation.aggregate({
      where: { produceId: flashProduce.id, status: 'ACTIVE' },
      _sum: { quantity: true },
    });
    const totalReservedQty = reservedSumAgg._sum.quantity ?? 0;

    if (res201 !== 4 || res409 !== 21 || res5xx !== 0 || totalReservedQty !== 20) {
      throw new Error(
        `Scenario 2 contention check failed: res201=${res201}, res409=${res409}, resInsuff=${resInsuff}, res5xx=${res5xx}, reservedQty=${totalReservedQty}`
      );
    }

    // Scenario 3: 20 Concurrent Identical Signed Razorpay `payment.captured` Webhooks
    const whOrder = await prisma.order.create({
      data: {
        produceId: flashProduce.id,
        buyerId: contenders[0].id,
        supplierId: farmer.id,
        agreedQuantity: 5,
        agreedPrice: 80,
        status: OrderStatus.PENDING,
      },
    });
    createdOrderIds.push(whOrder.id);

    const whPmt = await prisma.payment.create({
      data: {
        orderId: whOrder.id,
        buyerId: contenders[0].id,
        amount: 40000,
        currency: 'INR',
        status: 'PENDING',
        provider: 'mock',
        providerOrderId: `order_load_${suffix.slice(0, 12)}`,
        idempotencyKey: `pmt_load_${suffix}`,
      },
    });

    const whEventId = `evt_load_${suffix}`;
    const whPayloadStr = JSON.stringify({
      id: whEventId,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_load_${suffix}`,
            order_id: whPmt.providerOrderId,
            amount: 40000,
            notes: { orderId: whOrder.id },
          },
        },
      },
    });
    const whSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(Buffer.from(whPayloadStr, 'utf8'))
      .digest('hex');

    const whResults = await Promise.all(
      Array.from({ length: 20 }, () =>
        timedFetch(`${BASE_URL}/api/webhooks/razorpay`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': whSig,
            'x-razorpay-event-id': whEventId,
          },
          body: whPayloadStr,
        })
      )
    );

    const wh200 = whResults.filter(r => r.status === 200).length;
    const whProcessedCount = whResults.filter(r => r.status === 200 && r.body?.data?.duplicate === false).length;
    const whDuplicateCount = whResults.filter(r => r.status === 200 && r.body?.data?.duplicate === true).length;

    const [whRows, escrowRows, invoiceRows] = await Promise.all([
      prisma.webhookEvent.findMany({ where: { providerEventId: whEventId } }),
      prisma.escrowLedger.findMany({ where: { paymentId: whPmt.id } }),
      prisma.gstInvoice.findMany({ where: { paymentId: whPmt.id } }),
    ]);
    createdWebhookEventIds.push(...whRows.map(w => w.id));

    if (
      wh200 !== 20 ||
      whProcessedCount !== 1 ||
      whDuplicateCount !== 19 ||
      whRows.length !== 1 ||
      escrowRows.length !== 1 ||
      invoiceRows.length !== 1
    ) {
      throw new Error(
        `Scenario 3 webhook replay burst failed: wh200=${wh200}, processed=${whProcessedCount}, dup=${whDuplicateCount}, rows=${whRows.length}, escrow=${escrowRows.length}, inv=${invoiceRows.length}`
      );
    }

    // Scenario 4: Auth & Rate-Limit Protection while Health & /auth/me stay 200
    const otp1 = await timedFetch(`${BASE_URL}/api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: testPhone, purpose: 'LOGIN' }),
    });
    const otpBurst = await Promise.all(
      Array.from({ length: 6 }, () =>
        timedFetch(`${BASE_URL}/api/auth/otp/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: testPhone, purpose: 'LOGIN' }),
        })
      )
    );
    const otp429Count = otpBurst.filter(r => r.status === 429).length;
    const [healthRes, meRes] = await Promise.all([
      timedFetch(`${BASE_URL}/api/health/ready`),
      timedFetch(`${BASE_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${contenders[0].token}` },
      }),
    ]);

    if (otp1.status !== 200 || otp429Count !== 6 || healthRes.status !== 200 || meRes.status !== 200) {
      throw new Error(
        `Scenario 4 rate limit failed: otp1=${otp1.status}, otp429=${otp429Count}, health=${healthRes.status}, me=${meRes.status}`
      );
    }

    // Post-Load Financial Integrity Reconciliation Check
    const reconRes = await timedFetch(`${BASE_URL}/api/admin/reconciliation/run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const report = reconRes.body?.data?.report;
    if (report?.runId) createdReconIds.push(report.runId);

    if (reconRes.status !== 200 || report?.status !== 'MATCHED' || report?.discrepancyPaise !== 0) {
      throw new Error(
        `Post-load reconciliation failed: status=${report?.status}, discrepancyPaise=${report?.discrepancyPaise}`
      );
    }

    const summary = {
      executedAt: new Date().toISOString(),
      target: 'Compiled Express + PostGIS 16 + Redis 7 (dist/index.js)',
      scenario1GeoBurst: {
        requests: 100,
        status200Count: 100 - geoNon200,
        errors5xx: geo5xx,
        p50Ms: geoP50,
        p95Ms: geoP95,
        p99Ms: geoP99,
      },
      scenario2FlashSaleContention: {
        concurrentTravellers: 25,
        availableStockKg: 20,
        reserved201Count: res201,
        rejected409Count: res409,
        insufficientInventoryCount: resInsuff,
        errors5xx: res5xx,
        dbActiveReservedKg: totalReservedQty,
      },
      scenario3WebhookReplayBurst: {
        concurrentSignedRequests: 20,
        status200Count: wh200,
        processedCount: whProcessedCount,
        duplicateIdempotentCount: whDuplicateCount,
        webhookRowsCreated: whRows.length,
        escrowEntriesCreated: escrowRows.length,
        gstInvoicesCreated: invoiceRows.length,
      },
      scenario4RateLimitResilience: {
        initialOtpStatus: otp1.status,
        rateLimited429Count: otp429Count,
        healthReadyStatus: healthRes.status,
        authMeStatus: meRes.status,
      },
      postLoadReconciliation: {
        status: report.status,
        balanced: report.balanced,
        discrepancyPaise: report.discrepancyPaise,
      },
    };

    const reportPath = path.resolve(__dirname, '../../docs/phase6_load_test_report.md');
    const md = `# Phase 6 Automated Load & Concurrency Test Report

- **Timestamp (UTC)**: ${summary.executedAt}
- **Target**: \`${summary.target}\` (PostgreSQL 16 + PostGIS + Redis 7)

## Summary Results

| Scenario | Concurrency / Load | Measured Outcome | Status |
| --- | --- | --- | --- |
| 1. Corridor & Nearby Geo Burst | 100 concurrent HTTP requests | **0** 5xx errors · **p50 = ${geoP50} ms** · **p95 = ${geoP95} ms** (< 300 ms target) · **p99 = ${geoP99} ms** | PASS |
| 2. Flash-Sale Atomic Reservation | 25 Travellers racing for 20 kg (5 kg each) | Exact **4** \`201 Created\` · **21** \`409 Conflict\` (\`INSUFFICIENT_INVENTORY\`: ${resInsuff}) · **0** 5xx · **20 kg** reserved (zero oversell) | PASS |
| 3. Webhook Replay Concurrency Burst | 20 concurrent HMAC-signed \`payment.captured\` | **20** \`200 OK\` · **1** processed · **19** idempotent duplicates · **1** \`EscrowLedger\` · **1** \`GstInvoice\` | PASS |
| 4. Auth Rate-Limit & Health Isolation | 6 rapid burst OTP requests | **6/6** enforced \`429\` while \`/api/health/ready\` = \`200\` & \`/api/auth/me\` = \`200\` | PASS |
| Post-Load Financial Reconciliation | \`POST /api/admin/reconciliation/run\` | Status: **${report.status}** · Discrepancy: **${report.discrepancyPaise} paise** | PASS |

## Raw Telemetry JSON

\`\`\`json
${JSON.stringify(summary, null, 2)}
\`\`\`
`;
    fs.writeFileSync(reportPath, md, 'utf8');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    serverProc.kill('SIGTERM');

    // Clean up synthetic load fixtures
    await prisma.otpCode.deleteMany({ where: { phone: testPhone } });
    if (createdWebhookEventIds.length) {
      await prisma.webhookEvent.deleteMany({ where: { id: { in: createdWebhookEventIds } } });
    }
    if (createdOrderIds.length) {
      await prisma.gstInvoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.escrowLedger.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdProduceIds.length) {
      await prisma.stockReservation.deleteMany({ where: { produceId: { in: createdProduceIds } } });
      await prisma.produce.deleteMany({ where: { id: { in: createdProduceIds } } });
    }
    if (createdReconIds.length) {
      await prisma.reconciliationRun.deleteMany({ where: { id: { in: createdReconIds } } });
    }
    if (createdUserIds.length) {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: createdUserIds } } });
      await prisma.analyticsEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await resetRedisTestCounters('otp:');
    await resetRedisTestCounters('lock:');
    await closeRedis();
    await prisma.$disconnect();
  }
}

main().catch(err => {
  console.error('LOAD TEST FAILED:', err);
  process.exit(1);
});
