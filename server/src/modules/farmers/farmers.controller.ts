import { Request, Response } from 'express';
import { KycDocumentType } from '@prisma/client';
import { farmersService } from './farmers.service';
import { isNonEmptyString, isValidUUID } from '../../utils/validation';

const VALID_DOC_TYPES = Object.values(KycDocumentType);

export class FarmersController {
  async getOnboarding(req: Request, res: Response) {
    try {
      const onboarding = await farmersService.getOnboarding(req.user!.id);
      return res.json({ success: true, data: { onboarding } });
    } catch (error: any) {
      if (error.message === 'USER_NOT_FOUND') return res.status(404).json({ success: false, message: 'User not found' });
      req.log?.error({ err: error }, 'Get onboarding error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async upsertProfile(req: Request, res: Response) {
    try {
      const {
        displayName,
        preferredLanguage,
        village,
        district,
        state,
        pincode,
        upiId,
        bankAccountNumber,
        bankAccountLast4,
        ifscCode,
      } = req.body ?? {};

      if (
        !isNonEmptyString(displayName) ||
        !isNonEmptyString(village) ||
        !isNonEmptyString(district) ||
        !isNonEmptyString(state) ||
        !isNonEmptyString(pincode)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Valid displayName, village, district, state, and pincode are required',
        });
      }

      const profile = await farmersService.upsertProfile(req.user!.id, {
        displayName,
        preferredLanguage,
        village,
        district,
        state,
        pincode,
        upiId,
        bankAccountNumber,
        bankAccountLast4,
        ifscCode,
      });

      return res.json({ success: true, message: 'Farmer profile saved', data: { profile } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Upsert farmer profile error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async createFarm(req: Request, res: Response) {
    try {
      const { name, address, latitude, longitude } = req.body ?? {};
      const farm = await farmersService.createFarm(
        req.user!.id,
        req.user!.role,
        { name, address, latitude, longitude },
        req
      );
      return res.status(201).json({ success: true, message: 'Farm mapped successfully', data: { farm } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Create farm error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async updateFarm(req: Request, res: Response) {
    try {
      const farmId = req.params.id as string;
      if (!isValidUUID(farmId)) {
        return res.status(400).json({ success: false, message: 'Invalid farm ID format' });
      }

      const farm = await farmersService.updateFarm(
        req.user!.id,
        req.user!.role,
        farmId,
        (req.body ?? {}) as Record<string, unknown>,
        req
      );
      return res.json({ success: true, message: 'Farm updated successfully', data: { farm } });
    } catch (error: any) {
      if (error.message === 'FARM_NOT_FOUND') return res.status(404).json({ success: false, message: 'Farm not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Update farm error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async uploadKycDocument(req: Request, res: Response) {
    try {
      const docType = req.body?.docType;
      if (typeof docType !== 'string' || !VALID_DOC_TYPES.includes(docType as KycDocumentType)) {
        return res.status(400).json({ success: false, message: 'Valid docType is required' });
      }
      if (!req.file?.buffer) {
        return res.status(400).json({ success: false, message: 'KYC document file is required' });
      }

      const document = await farmersService.uploadKycDocument(
        req.user!.id,
        req.user!.role,
        docType as KycDocumentType,
        req.file.buffer,
        req
      );
      return res.status(201).json({ success: true, message: 'KYC document uploaded securely', data: { document } });
    } catch (error: any) {
      if (error.message === 'FILE_TOO_LARGE') return res.status(400).json({ success: false, message: 'File exceeds maximum size of 5 MB' });
      if (error.message === 'UNSUPPORTED_KYC_FILE_TYPE') return res.status(400).json({ success: false, message: 'Only JPEG, PNG, WebP, or PDF documents are allowed' });
      req.log?.error({ err: error }, 'Upload KYC document error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async submitKyc(req: Request, res: Response) {
    try {
      const result = await farmersService.submitKyc(req.user!.id, req.user!.role, req);
      return res.json({ success: true, message: 'KYC submitted for Admin review', data: result });
    } catch (error: any) {
      if (error.message === 'PROFILE_INCOMPLETE') return res.status(400).json({ success: false, message: 'Complete your farmer profile before submitting KYC' });
      if (error.message === 'FARM_REQUIRED') return res.status(400).json({ success: false, message: 'Map at least one farm before submitting KYC' });
      if (error.message === 'KYC_DOCUMENTS_REQUIRED') {
        return res.status(400).json({
          success: false,
          message: 'Upload at least 1 identity document (Aadhaar/PAN/Selfie) and 1 supporting document (Bank Passbook/Farm Proof)',
        });
      }
      req.log?.error({ err: error }, 'Submit KYC error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const farmersController = new FarmersController();
