import { Router } from 'express';
import { ENV } from '../../config/env';
import { authenticate } from '../../infra/middleware/auth';
import { sendCachedJson } from '../../infra/middleware/httpCache';
import { privacyService } from './privacy.service';

export const userPrivacyRouter = Router();
export const legalRouter = Router();

userPrivacyRouter.get('/me/data-export', authenticate, async (req, res) => {
  try {
    const exportData = await privacyService.exportMyData(req.user!.id);
    return res.json({ success: true, data: exportData });
  } catch (err: any) {
    if (err?.message === 'USER_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    return res.status(500).json({ success: false, message: 'Failed to export user data' });
  }
});

userPrivacyRouter.post('/me/delete-account', authenticate, async (req, res) => {
  try {
    const result = await privacyService.deleteMyAccount(
      req.user!.id,
      req.user!.role,
      {
        confirmation: req.body?.confirmation,
        reason: req.body?.reason,
      },
      req
    );
    res.clearCookie('refreshToken', { path: '/api/auth' });
    return res.json({ success: true, message: result.message, data: result });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    }
    if (msg.startsWith('ACCOUNT_DELETION_BLOCKED:')) {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_DELETION_BLOCKED',
        message: msg.replace('ACCOUNT_DELETION_BLOCKED:', ''),
      });
    }
    if (msg === 'ACCOUNT_ALREADY_DELETED') {
      return res.status(409).json({ success: false, message: 'Account already deleted' });
    }
    return res.status(500).json({ success: false, message: 'Failed to process account deletion' });
  }
});

legalRouter.get('/privacy-policy', (req, res) => {
  return sendCachedJson(req, res, {
    success: true,
    data: {
      version: 'dpdp-2026-v1',
      effectiveDate: '2026-12-01',
      controllerName: ENV.PLATFORM_LEGAL_NAME,
      grievanceOfficerEmail: 'grievance@farmerconnect.local',
      dpdpRights: [
        'Right to Access & Data Export (GET /api/users/me/data-export)',
        'Right to Erasure & Anonymization (POST /api/users/me/delete-account)',
        'Contact Masking in Order Chat & Virtual Masked Bridge Calling',
        'Multi-Channel Notification Opt-Out & Quiet Hours Control',
      ],
      retentionPolicy:
        'Personal identifiers (email, phone, KYC files, device tokens) are permanently erased on deletion; GST invoices, double-entry EscrowLedger rows, and AuditLog entries remain anonymized for 8 years under Indian tax and RBI compliance requirements.',
      simulationDisclosure: {
        paymentProvider: ENV.PAYMENT_PROVIDER,
        razorpayMode: ENV.RAZORPAY_MODE,
        kycProvider: ENV.KYC_PROVIDER,
        mapsProvider: ENV.MAPS_PROVIDER,
        isLivePayments: ENV.PAYMENT_PROVIDER === 'razorpay' && ENV.RAZORPAY_MODE === 'live',
      },
    },
  }, 120);
});

legalRouter.get('/terms', (req, res) => {
  return sendCachedJson(req, res, {
    success: true,
    data: {
      version: 'dpdp-2026-v1',
      pilotCorridor: 'Bengaluru–Mysuru NH275 (BLR_MYS_NH275)',
      cancellationAndNoShowPolicy: {
        travellerFreeCancelHours: 2,
        lateCancelFeeBps: ENV.LATE_CANCEL_FEE_BPS,
        noShowFeeBps: ENV.NO_SHOW_FEE_BPS,
      },
      disputeResolutionSlaHours: 48,
      simulationNotice:
        ENV.PAYMENT_PROVIDER === 'razorpay' && ENV.RAZORPAY_MODE === 'live'
          ? 'Live Razorpay Route settlement active.'
          : 'Simulated / Sandbox test mode active when PAYMENT_PROVIDER=mock or RAZORPAY_MODE=test.',
    },
  }, 120);
});
