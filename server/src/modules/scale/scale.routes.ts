import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { scaleService } from './scale.service';

export const adminScaleRouter = Router();

adminScaleRouter.use(authenticate, authorize(['ADMIN']));

adminScaleRouter.get('/maps-telemetry', async (req, res) => {
  try {
    const data = await scaleService.getMapsTelemetry();
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Maps telemetry error');
    return res.status(500).json({ success: false, message: 'Failed to load maps telemetry' });
  }
});

adminScaleRouter.patch('/maps-provider', async (req, res) => {
  try {
    const data = await scaleService.switchMapsProvider(
      req.user!.id,
      {
        provider: String(req.body?.provider || ''),
        corridorCode: typeof req.body?.corridorCode === 'string' ? req.body.corridorCode : undefined,
      },
      req
    );
    return res.json({ success: true, message: `Maps provider switched to ${data.provider}`, data });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    }
    if (msg === 'CORRIDOR_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Corridor not found' });
    }
    req.log?.error({ err }, 'Switch maps provider error');
    return res.status(500).json({ success: false, message: 'Failed to switch maps provider' });
  }
});

adminScaleRouter.get('/readiness', async (req, res) => {
  try {
    const auditBudget = req.query.audit === 'true';
    const data = await scaleService.getSystemReadiness(req.user!.id, auditBudget, req);
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Scale readiness error');
    return res.status(500).json({ success: false, message: 'Failed to load scale readiness report' });
  }
});

adminScaleRouter.post('/finops-check', async (req, res) => {
  try {
    const data = await scaleService.getSystemReadiness(req.user!.id, true, req);
    return res.json({ success: true, message: 'FinOps & readiness audit recorded', data });
  } catch (err) {
    req.log?.error({ err }, 'FinOps check error');
    return res.status(500).json({ success: false, message: 'Failed to run FinOps budget check' });
  }
});
