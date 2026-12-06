import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prisma } from './src/prismaClient';

describe('Production Mode Security Guards', () => {
  let originalNodeEnv: string | undefined;
  let app: any;

  beforeAll(async () => {
    originalNodeEnv = process.env.NODE_ENV;
    vi.resetModules();
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'test-secret-key-for-testing-only-1234';
    const mod = await import('./src/index');
    app = mod.default;
  });

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.resetModules();
  });

  it('should block mock payment webhook simulation in production', async () => {
    const buyer = await prisma.user.findFirst({ where: { role: 'BUYER' } });
    const secret = process.env.JWT_SECRET!;
    const token = jwt.sign({ userId: buyer!.id, role: 'BUYER' }, secret, { expiresIn: '1h' });

    const res = await request(app)
      .post('/api/payments/123e4567-e89b-42d3-a456-426614174000/simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ success: true });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/disabled in production/i);
  });
});
