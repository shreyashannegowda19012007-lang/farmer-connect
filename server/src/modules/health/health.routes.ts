import { Router } from 'express';
import { prisma } from '../../infra/prisma';
import { isRedisHealthy } from '../../infra/redis';

const router = Router();

// GET /api/health — fast liveness check
router.get('/', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// GET /api/health/ready — deep readiness check (PostgreSQL + PostGIS + Redis)
router.get('/ready', async (_req, res) => {
  const checks: Record<string, { ok: boolean; detail?: string }> = {
    postgres: { ok: false },
    postgis: { ok: false },
    redis: { ok: false },
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.postgres = { ok: true };

    const postgisRows = await prisma.$queryRaw<Array<{ version: string }>>`SELECT PostGIS_Version() AS version`;
    checks.postgis = { ok: true, detail: postgisRows[0]?.version };
  } catch (err: any) {
    checks.postgres = { ok: false, detail: err?.message || 'Database check failed' };
  }

  try {
    const redisOk = await isRedisHealthy();
    checks.redis = { ok: redisOk };
  } catch (err: any) {
    checks.redis = { ok: false, detail: err?.message || 'Redis check failed' };
  }

  const allReady = checks.postgres.ok && checks.postgis.ok && checks.redis.ok;
  return res.status(allReady ? 200 : 503).json({
    status: allReady ? 'ready' : 'degraded',
    timestamp: new Date().toISOString(),
    checks,
  });
});

export default router;
