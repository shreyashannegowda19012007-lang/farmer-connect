import { Router } from 'express';
import { Role, VerificationStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { adminOpsService } from './adminOps.service';

const router = Router();
router.use(authenticate, authorize(['ADMIN']));

function mapAdminOpsError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (msg === 'USER_NOT_FOUND' || msg === 'PAYOUT_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'User or payout not found' });
  }
  if (
    msg === 'PAYOUT_HELD_BY_DISPUTE' ||
    msg === 'PAYOUT_REVERSED' ||
    msg.startsWith('PAYOUT_CANNOT_BE_HELD:')
  ) {
    return res.status(409).json({
      success: false,
      code: msg.split(':')[0],
      message:
        msg === 'PAYOUT_HELD_BY_DISPUTE'
          ? 'Resolve the active order dispute before approving this payout'
          : msg,
    });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

router.get('/ops/overview', async (_req, res) => {
  try {
    const overview = await adminOpsService.getOpsOverview();
    return res.json({ success: true, data: { overview } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to fetch operations overview');
  }
});

router.get('/users', async (req, res) => {
  try {
    const rawRole = typeof req.query.role === 'string' ? req.query.role.toUpperCase() : undefined;
    const role = rawRole && Object.values(Role).includes(rawRole as Role) ? (rawRole as Role) : undefined;
    const rawVer =
      typeof req.query.verificationStatus === 'string'
        ? req.query.verificationStatus.toUpperCase()
        : undefined;
    const verificationStatus =
      rawVer && Object.values(VerificationStatus).includes(rawVer as VerificationStatus)
        ? (rawVer as VerificationStatus)
        : undefined;
    const isSuspended =
      req.query.isSuspended === 'true'
        ? true
        : req.query.isSuspended === 'false'
        ? false
        : undefined;

    const users = await adminOpsService.listUsers({
      role,
      verificationStatus,
      isSuspended,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 100,
    });
    return res.json({ success: true, data: { users } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to list users');
  }
});

router.patch('/users/:id/suspend', async (req, res) => {
  try {
    const user = await adminOpsService.suspendUser(
      String(req.params.id),
      req.user!.id,
      String(req.body?.reason || ''),
      req
    );
    return res.json({ success: true, message: 'User account suspended', data: { user } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to suspend user');
  }
});

router.patch('/users/:id/reactivate', async (req, res) => {
  try {
    const user = await adminOpsService.reactivateUser(String(req.params.id), req.user!.id, req);
    return res.json({ success: true, message: 'User account reactivated', data: { user } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to reactivate user');
  }
});

router.post('/payouts/:id/hold', async (req, res) => {
  try {
    const payout = await adminOpsService.holdPayout(
      String(req.params.id),
      req.user!.id,
      String(req.body?.reason || ''),
      req
    );
    return res.json({ success: true, message: 'Payout placed ON_HOLD', data: { payout } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to hold payout');
  }
});

router.post('/payouts/:id/approve', async (req, res) => {
  try {
    const executeNow = req.body?.executeNow !== false;
    const payout = await adminOpsService.approvePayout(
      String(req.params.id),
      req.user!.id,
      executeNow,
      req
    );
    return res.json({ success: true, message: 'Payout approved', data: { payout } });
  } catch (err) {
    return mapAdminOpsError(res, err, 'Failed to approve payout');
  }
});

export default router;
