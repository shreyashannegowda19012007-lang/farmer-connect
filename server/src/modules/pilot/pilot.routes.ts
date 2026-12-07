import { Router } from 'express';
import { MapsProviderType, PilotStage, Role } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { sendCachedJson } from '../../infra/middleware/httpCache';
import { pilotConfigService } from './pilotConfig.service';
import { pilotKpiService } from './pilotKpi.service';
import { analyticsService } from './analytics.service';

export const publicCorridorsRouter = Router();
export const publicPilotRouter = Router();
export const analyticsRouter = Router();
export const adminPilotRouter = Router();

function mapPilotError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (msg === 'CORRIDOR_NOT_FOUND' || msg === 'FLAG_NOT_FOUND' || msg === 'INVITE_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'Pilot resource not found' });
  }
  if (msg === 'CORRIDOR_ALREADY_EXISTS') {
    return res.status(409).json({ success: false, message: 'Corridor code already exists' });
  }
  if (err?.code === 'P2002') {
    return res.status(409).json({ success: false, message: 'Invite code already exists' });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  if (msg.startsWith('RATE_LIMITED:')) {
    return res.status(429).json({ success: false, message: msg.replace('RATE_LIMITED:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

publicCorridorsRouter.get('/', async (req, res) => {
  try {
    const corridors = await pilotConfigService.listPublicCorridors();
    return sendCachedJson(req, res, { success: true, data: { corridors } }, 0);
  } catch (err) {
    return mapPilotError(res, err, 'Failed to fetch active corridors');
  }
});

publicPilotRouter.get('/config', async (req, res) => {
  try {
    const code = typeof req.query.corridorCode === 'string' ? req.query.corridorCode : 'BLR_MYS_NH275';
    const data = await pilotConfigService.getPublicConfig(code);
    return res.json({ success: true, data });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to fetch pilot configuration');
  }
});

analyticsRouter.use(authenticate);
analyticsRouter.post('/events', async (req, res) => {
  try {
    const event = await analyticsService.ingestClientEvent(
      req.user!.id,
      req.user!.role,
      {
        eventName: req.body?.eventName,
        corridorCode: req.body?.corridorCode,
        entityType: req.body?.entityType,
        entityId: req.body?.entityId,
        properties: req.body?.properties,
      },
      (req as any).requestId
    );
    return res.status(201).json({ success: true, data: { event } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to ingest analytics event');
  }
});

adminPilotRouter.use(authenticate, authorize(['ADMIN']));

adminPilotRouter.get('/kpis', async (req, res) => {
  try {
    const code = typeof req.query.corridorCode === 'string' ? req.query.corridorCode : 'BLR_MYS_NH275';
    const data = await pilotKpiService.computeLiveMetrics(code);
    return res.json({ success: true, data });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to compute live pilot KPIs');
  }
});

adminPilotRouter.post('/snapshots/run', async (req, res) => {
  try {
    const code = typeof req.body?.corridorCode === 'string' ? req.body.corridorCode : 'BLR_MYS_NH275';
    const snapshot = await pilotKpiService.generateDailySnapshot(code, req.user!.id, req);
    return res.status(201).json({ success: true, message: 'Daily KPI snapshot generated', data: { snapshot } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to generate daily KPI snapshot');
  }
});

adminPilotRouter.get('/corridors', async (_req, res) => {
  try {
    const corridors = await pilotConfigService.listCorridors();
    return res.json({ success: true, data: { corridors } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to load pilot corridors');
  }
});

adminPilotRouter.post('/corridors', async (req, res) => {
  try {
    const corridor = await pilotConfigService.createCorridor(
      req.user!.id,
      {
        code: String(req.body?.code || ''),
        name: String(req.body?.name || ''),
        cityOrigin: String(req.body?.cityOrigin || ''),
        cityDestination: String(req.body?.cityDestination || ''),
        state: String(req.body?.state || ''),
        highwayCode: typeof req.body?.highwayCode === 'string' ? req.body.highwayCode : undefined,
        centerLat: Number(req.body?.centerLat),
        centerLng: Number(req.body?.centerLng),
        corridorRadiusKm: req.body?.corridorRadiusKm !== undefined ? Number(req.body.corridorRadiusKm) : 25,
        stage: req.body?.stage ? (String(req.body.stage).toUpperCase() as PilotStage) : PilotStage.OPEN_CORRIDOR,
        defaultMapsProvider: req.body?.defaultMapsProvider
          ? (String(req.body.defaultMapsProvider).toUpperCase() as MapsProviderType)
          : MapsProviderType.MOCK,
        payoutSlaHours: req.body?.payoutSlaHours !== undefined ? Number(req.body.payoutSlaHours) : 24,
      },
      req
    );
    return res.status(201).json({ success: true, message: 'Expansion corridor created', data: { corridor } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to create expansion corridor');
  }
});

adminPilotRouter.patch('/corridors/:code', async (req, res) => {
  try {
    const corridor = await pilotConfigService.updateCorridor(
      String(req.params.code),
      req.user!.id,
      {
        stage: req.body?.stage ? (String(req.body.stage).toUpperCase() as PilotStage) : undefined,
        corridorRadiusKm: req.body?.corridorRadiusKm !== undefined ? Number(req.body.corridorRadiusKm) : undefined,
        payoutSlaHours: req.body?.payoutSlaHours !== undefined ? Number(req.body.payoutSlaHours) : undefined,
        targetVerifiedFarmers:
          req.body?.targetVerifiedFarmers !== undefined ? Number(req.body.targetVerifiedFarmers) : undefined,
        targetMonthlyBookings:
          req.body?.targetMonthlyBookings !== undefined ? Number(req.body.targetMonthlyBookings) : undefined,
        targetPickupCompletionBps:
          req.body?.targetPickupCompletionBps !== undefined ? Number(req.body.targetPickupCompletionBps) : undefined,
        targetPaymentSuccessBps:
          req.body?.targetPaymentSuccessBps !== undefined ? Number(req.body.targetPaymentSuccessBps) : undefined,
        targetPayoutSlaBps:
          req.body?.targetPayoutSlaBps !== undefined ? Number(req.body.targetPayoutSlaBps) : undefined,
        targetAppRating: req.body?.targetAppRating !== undefined ? Number(req.body.targetAppRating) : undefined,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
      },
      req
    );
    return res.json({ success: true, message: 'Corridor configuration updated', data: { corridor } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to update corridor configuration');
  }
});

adminPilotRouter.get('/invites', async (req, res) => {
  try {
    const code = typeof req.query.corridorCode === 'string' ? req.query.corridorCode : undefined;
    const invites = await pilotConfigService.listInvites(code);
    return res.json({ success: true, data: { invites } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to list beta invite codes');
  }
});

adminPilotRouter.post('/invites', async (req, res) => {
  try {
    const invite = await pilotConfigService.createInvite(
      req.user!.id,
      {
        corridorCode: req.body?.corridorCode,
        code: req.body?.code,
        allowedRole: req.body?.allowedRole ? (String(req.body.allowedRole).toUpperCase() as Role) : null,
        maxUses: req.body?.maxUses !== undefined ? Number(req.body.maxUses) : 10,
        expiresAt: req.body?.expiresAt ?? null,
      },
      req
    );
    return res.status(201).json({ success: true, message: 'Beta invite code created', data: { invite } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to create beta invite code');
  }
});

adminPilotRouter.patch('/invites/:id', async (req, res) => {
  try {
    if (typeof req.body?.isActive !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isActive boolean is required' });
    }
    const invite = await pilotConfigService.toggleInvite(
      String(req.params.id),
      req.user!.id,
      req.body.isActive,
      req
    );
    return res.json({ success: true, message: 'Invite code updated', data: { invite } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to update invite code');
  }
});

adminPilotRouter.get('/flags', async (_req, res) => {
  try {
    const flags = await pilotConfigService.listFlags();
    return res.json({ success: true, data: { flags } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to fetch feature flags');
  }
});

adminPilotRouter.patch('/flags/:key', async (req, res) => {
  try {
    const flag = await pilotConfigService.updateFlag(
      String(req.params.key),
      req.user!.id,
      {
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        rolloutPercent:
          req.body?.rolloutPercent !== undefined ? Number(req.body.rolloutPercent) : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      },
      req
    );
    return res.json({ success: true, message: 'Feature flag updated', data: { flag } });
  } catch (err) {
    return mapPilotError(res, err, 'Failed to update feature flag');
  }
});

adminPilotRouter.get('/digest/export', async (req, res) => {
  try {
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const corridorCode = typeof req.query.corridorCode === 'string' ? req.query.corridorCode : 'BLR_MYS_NH275';
    const digest = await pilotKpiService.exportDigest(format, corridorCode);
    res.setHeader('Content-Type', digest.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="pilot-ops-digest-${corridorCode.toLowerCase()}.${format}"`
    );
    return res.send(digest.body);
  } catch (err) {
    return mapPilotError(res, err, 'Failed to export pilot digest');
  }
});
