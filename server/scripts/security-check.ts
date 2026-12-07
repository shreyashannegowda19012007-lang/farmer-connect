import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { AuditAction, Role } from '@prisma/client';
import { createApp } from '../src/app';
import { ENV } from '../src/config/env';
import { prisma } from '../src/infra/prisma';
import { closeQueues } from '../src/infra/queues';
import { closeRedis } from '../src/infra/redis';

function assert(condition: boolean, label: string) {
  if (!condition) {
    throw new Error(`SECURITY GATE FAILED: ${label}`);
  }
}

async function main() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const createdUserIds: string[] = [];

  try {
    // Check 1: Production Env validation logic blocks weak JWT_SECRET or wildcard CORS in strict mode
    assert(
      Boolean(ENV.JWT_SECRET && ENV.JWT_SECRET.trim().length >= 16),
      'JWT_SECRET configured cleanly'
    );
    assert(
      !(ENV.NODE_ENV === 'production' && ENV.CORS_ORIGINS.includes('*')),
      'Wildcard CORS forbidden in production'
    );

    // Check 2: Helmet Security Headers on /api/health & /api/legal/privacy-policy
    const healthRes = await request(app).get('/api/health');
    assert(healthRes.status === 200 && healthRes.body?.status === 'ok', 'Health live returns 200');
    assert(healthRes.headers['x-content-type-options'] === 'nosniff', 'Helmet nosniff header present');
    assert(healthRes.headers['x-frame-options'] === 'DENY', 'Helmet x-frame-options DENY present');
    assert(Boolean(healthRes.headers['content-security-policy']), 'Helmet CSP header present');

    // Check 3: Zero passwordHash / tokenHash / otpHash / key secrets leak in sampled responses
    const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const testUser = await prisma.user.create({
      data: {
        email: `sec-check-${suffix}@test.com`,
        passwordHash: '$2b$10$SECRET_HASH_SHOULD_NEVER_LEAK',
        name: 'Security Gate User',
        role: Role.BUYER,
        location: 'Bengaluru',
      },
    });
    createdUserIds.push(testUser.id);

    const token = jwt.sign({ userId: testUser.id }, ENV.JWT_SECRET!, {
      algorithm: 'HS256',
      expiresIn: '15m',
    });

    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    const exportRes = await request(app)
      .get('/api/users/me/data-export')
      .set('Authorization', `Bearer ${token}`);
    const serializedSamples = JSON.stringify([meRes.body, exportRes.body]);

    for (const sensitiveKey of [
      'passwordHash',
      'tokenHash',
      'codeHash',
      'pickupOtpHash',
      'RAZORPAY_KEY_SECRET',
      'FCM_SERVER_KEY',
      'SECRET_HASH_SHOULD_NEVER_LEAK',
    ]) {
      assert(!serializedSamples.includes(sensitiveKey), `Sensitive secret field ${sensitiveKey} never leaked`);
    }

    // Check 4: Private KYC folder is NOT exposed via /uploads/public traversal
    const kycTraversalRes = await request(app).get('/uploads/public/../private-kyc/seed/kyc-aadhaar-front.png');
    assert(
      kycTraversalRes.status === 404 || kycTraversalRes.status === 403,
      `Private KYC path traversal blocked (got ${kycTraversalRes.status})`
    );
    const seedKycExists = fs.existsSync(
      path.resolve(__dirname, '../uploads/private-kyc/seed/kyc-aadhaar-front.png')
    );
    if (seedKycExists) {
      const directPrivate = await request(app).get('/uploads/private-kyc/seed/kyc-aadhaar-front.png');
      assert(directPrivate.status === 404, 'Private KYC static directory never directly served');
    }

    // Check 5: Suspended and Deleted accounts immediately rejected cleanly
    await prisma.user.update({
      where: { id: testUser.id },
      data: { isSuspended: true, suspendedReason: 'Security gate check' },
    });
    const suspRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert(
      suspRes.status === 403 && suspRes.body?.code === 'ACCOUNT_SUSPENDED',
      'Suspended user rejected with 403 ACCOUNT_SUSPENDED'
    );

    await prisma.user.update({
      where: { id: testUser.id },
      data: { isSuspended: false, deletedAt: new Date(), anonymizedAt: new Date() },
    });
    const delRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert(
      delRes.status === 401 && delRes.body?.code === 'ACCOUNT_DELETED',
      'Deleted user rejected with 401 ACCOUNT_DELETED'
    );

    // Check 6: Payment simulation endpoint blocked when NODE_ENV=production
    const prevNodeEnv = process.env.NODE_ENV;
    let simProdResStatus = 0;
    try {
      process.env.NODE_ENV = 'production';
      const simRes = await request(app)
        .post('/api/payments/00000000-0000-0000-0000-000000000000/simulate')
        .set('Authorization', `Bearer ${token}`)
        .send({ success: true });
      simProdResStatus = simRes.status;
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
    // Restore active account check passed above; production mode rejects simulation with 403 or 401 before processing
    assert(
      simProdResStatus === 403 || simProdResStatus === 401,
      `Simulation disabled in production mode (got ${simProdResStatus})`
    );

    // Also test non-deleted user in production mode gets explicit 403 from simulation guard
    await prisma.user.update({
      where: { id: testUser.id },
      data: { deletedAt: null, anonymizedAt: null },
    });
    let simActiveProdStatus = 0;
    try {
      process.env.NODE_ENV = 'production';
      const simActiveRes = await request(app)
        .post('/api/payments/00000000-0000-0000-0000-000000000000/simulate')
        .set('Authorization', `Bearer ${token}`)
        .send({ success: true });
      simActiveProdStatus = simActiveRes.status;
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
    assert(
      simActiveProdStatus === 403,
      `Active user simulation explicitly returns 403 in production mode (got ${simActiveProdStatus})`
    );

    // Record security audit check event
    await prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: null,
        action: AuditAction.SECURITY_AUDIT_RUN,
        entityType: 'SecurityGate',
        metadata: { checksPassed: 6, status: 'PASS' },
      },
    });

    console.log(
      JSON.stringify({
        status: 'PASS',
        checks: [
          'ENV_SECRET_GUARD',
          'HELMET_SECURITY_HEADERS',
          'NO_SENSITIVE_FIELD_LEAK',
          'PRIVATE_KYC_ISOLATION',
          'SUSPENDED_AND_DELETED_LOCKOUT',
          'PRODUCTION_SIMULATION_BLOCKED',
        ],
      })
    );
  } finally {
    if (createdUserIds.length) {
      await prisma.analyticsEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
    httpServer.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
