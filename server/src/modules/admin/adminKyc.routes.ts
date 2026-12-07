import { Router } from 'express';
import { VerificationStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { adminKycService } from './adminKyc.service';
import { isNonEmptyString, isValidUUID } from '../../utils/validation';

const router = Router();
const VALID_STATUSES = Object.values(VerificationStatus);

router.use(authenticate, authorize(['ADMIN']));

router.get('/queue', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
    if (rawStatus && !VALID_STATUSES.includes(rawStatus as VerificationStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid verification status filter' });
    }
    const page = req.query.page ? Math.max(1, Number(req.query.page) || 1) : 1;
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit) || 20)) : 20;

    const data = await adminKycService.listQueue({
      status: rawStatus as VerificationStatus | undefined,
      page,
      limit,
    });
    return res.json({ success: true, data });
  } catch (error) {
    req.log?.error({ err: error }, 'Admin KYC queue error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/:farmerId/documents/:docId/url', async (req, res) => {
  try {
    const { farmerId, docId } = req.params;
    if (!isValidUUID(farmerId) || !isValidUUID(docId)) {
      return res.status(400).json({ success: false, message: 'Invalid farmerId or docId format' });
    }

    const data = await adminKycService.getSignedDocumentUrl(farmerId, docId, req.user!.id, req);
    return res.json({ success: true, data });
  } catch (error: any) {
    if (error.message === 'DOCUMENT_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'KYC document not found for this farmer' });
    }
    req.log?.error({ err: error }, 'Get signed KYC document URL error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/:farmerId/approve', async (req, res) => {
  try {
    const { farmerId } = req.params;
    if (!isValidUUID(farmerId)) {
      return res.status(400).json({ success: false, message: 'Invalid farmerId format' });
    }
    const data = await adminKycService.approveFarmer(farmerId, req.user!.id, req);
    return res.json({ success: true, message: 'Farmer KYC approved', data });
  } catch (error: any) {
    if (error.message === 'FARMER_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Farmer not found' });
    }
    req.log?.error({ err: error }, 'Approve KYC error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/:farmerId/reject', async (req, res) => {
  try {
    const { farmerId } = req.params;
    const { reason } = req.body ?? {};
    if (!isValidUUID(farmerId)) {
      return res.status(400).json({ success: false, message: 'Invalid farmerId format' });
    }
    if (!isNonEmptyString(reason)) {
      return res.status(400).json({ success: false, message: 'A rejection reason is required' });
    }

    const data = await adminKycService.rejectFarmer(farmerId, req.user!.id, reason, req);
    return res.json({ success: true, message: 'Farmer KYC rejected', data });
  } catch (error: any) {
    if (error.message === 'FARMER_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Farmer not found' });
    }
    req.log?.error({ err: error }, 'Reject KYC error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
