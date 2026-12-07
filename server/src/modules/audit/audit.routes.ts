import { Router } from 'express';
import { AuditAction } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { auditService } from './audit.service';
import { isValidUUID } from '../../utils/validation';

const router = Router();
const VALID_ACTIONS = new Set<string>(Object.values(AuditAction));

// GET /api/admin/audit-logs (ADMIN only)
router.get('/', authenticate, authorize(['ADMIN']), async (req, res) => {
  try {
    const actionRaw = typeof req.query.action === 'string' ? req.query.action.trim() : undefined;
    if (actionRaw && !VALID_ACTIONS.has(actionRaw)) {
      return res.status(400).json({ success: false, message: 'Invalid audit action filter' });
    }

    const actorId = typeof req.query.actorId === 'string' && req.query.actorId.trim() ? req.query.actorId.trim() : undefined;
    if (actorId && !isValidUUID(actorId)) {
      return res.status(400).json({ success: false, message: 'Invalid actorId format' });
    }

    const entityType =
      typeof req.query.entityType === 'string' && req.query.entityType.trim()
        ? req.query.entityType.trim()
        : undefined;

    const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    const from = fromRaw ? new Date(fromRaw) : undefined;
    const to = toRaw ? new Date(toRaw) : undefined;

    if ((from && isNaN(from.getTime())) || (to && isNaN(to.getTime()))) {
      return res.status(400).json({ success: false, message: 'Invalid date range filter' });
    }

    const page = req.query.page ? Math.max(1, Number(req.query.page) || 1) : 1;
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 25)) : 25;

    const data = await auditService.listLogs({
      action: actionRaw as AuditAction | undefined,
      actorId,
      entityType,
      from,
      to,
      page,
      limit,
    });

    res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'List audit logs error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
