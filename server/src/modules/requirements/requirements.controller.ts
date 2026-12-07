import { Request, Response } from 'express';
import { requirementsService } from './requirements.service';
import { isNonEmptyString, isPositiveFiniteNumber, isValidUUID } from '../../utils/validation';

export class RequirementsController {
  async listOpen(req: Request, res: Response) {
    try {
      const requirements = await requirementsService.listOpen(req.user!.id, req.user!.role);
      res.json({ success: true, data: { requirements } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get requirements error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async listMine(req: Request, res: Response) {
    try {
      const requirements = await requirementsService.listMine(req.user!.id);
      res.json({ success: true, data: { requirements } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get my requirements error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const reqId = req.params.id as string;
      if (!isValidUUID(reqId)) {
        return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
      }
      const requirement = await requirementsService.getById(reqId, req.user!.id, req.user!.role);
      res.json({ success: true, data: { requirement } });
    } catch (error: any) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ success: false, message: 'Requirement not found' });
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Cannot view another buyer requirement' });
      }
      req.log?.error({ err: error }, 'Get requirement by id error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async create(req: Request, res: Response) {
    try {
      const { crop, quantity, qualityGrade, deliveryLocation } = req.body ?? {};
      if (
        !isNonEmptyString(crop) ||
        !isPositiveFiniteNumber(quantity) ||
        !isNonEmptyString(qualityGrade) ||
        !isNonEmptyString(deliveryLocation)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Valid crop, quantity, qualityGrade, and deliveryLocation are required',
        });
      }

      const requirement = await requirementsService.create(
        req.user!.id,
        {
          crop: crop.trim(),
          quantity,
          qualityGrade: qualityGrade.trim(),
          deliveryLocation: deliveryLocation.trim(),
        },
        req
      );
      res.status(201).json({ success: true, message: 'Requirement created successfully', data: { requirement } });
    } catch (error) {
      req.log?.error({ err: error }, 'Create requirement error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const reqId = req.params.id as string;
      if (!isValidUUID(reqId)) {
        return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
      }
      const requirement = await requirementsService.update(
        reqId,
        req.user!.id,
        req.user!.role,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.json({ success: true, message: 'Requirement updated successfully', data: { requirement } });
    } catch (error: any) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ success: false, message: 'Requirement not found' });
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to modify this record' });
      }
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Update requirement error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async delete(req: Request, res: Response) {
    try {
      const reqId = req.params.id as string;
      if (!isValidUUID(reqId)) {
        return res.status(400).json({ success: false, message: 'Invalid requirement ID format' });
      }
      await requirementsService.delete(reqId, req.user!.id, req.user!.role);
      res.json({ success: true, message: 'Requirement deleted successfully' });
    } catch (error: any) {
      if (error.message === 'NOT_FOUND') return res.status(404).json({ success: false, message: 'Requirement not found' });
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to delete this record' });
      }
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Delete requirement error');
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const requirementsController = new RequirementsController();
