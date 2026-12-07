import { Request, Response } from 'express';
import { ListingTier, ProduceUnit } from '@prisma/client';
import { geoService } from '../geo/geo.service';
import { produceService } from './produce.service';
import { parseProduceFilters, validateCreateProduceBody } from './produce.validators';
import { isValidCoordinates, isValidUUID } from '../../utils/validation';

export class ProduceController {
  async listAvailable(req: Request, res: Response) {
    try {
      const filters = parseProduceFilters(req, false);
      const produce = await produceService.listAvailable(filters);
      return res.json({ success: true, data: { produce } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('INVALID_QUERY:')) {
        return res.status(400).json({ success: false, message: error.message.slice('INVALID_QUERY:'.length) });
      }
      req.log?.error({ err: error }, 'Get produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async listMine(req: Request, res: Response) {
    try {
      const filters = parseProduceFilters(req, true);
      const produce = await produceService.listMine(req.user!.id, filters);
      return res.json({ success: true, data: { produce } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('INVALID_QUERY:')) {
        return res.status(400).json({ success: false, message: error.message.slice('INVALID_QUERY:'.length) });
      }
      req.log?.error({ err: error }, 'Get my produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async listNearby(req: Request, res: Response) {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      const radiusKm = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : 50;

      if (!isValidCoordinates(lat, lng)) {
        return res.status(400).json({ success: false, message: 'Valid lat and lng coordinates are required' });
      }
      if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 2000) {
        return res.status(400).json({ success: false, message: 'radiusKm must be a positive number up to 2000' });
      }

      const crop = typeof req.query.crop === 'string' && req.query.crop.trim() ? req.query.crop.trim() : undefined;
      const grade = typeof req.query.grade === 'string' && req.query.grade.trim() ? req.query.grade.trim() : undefined;

      const rawTier = typeof req.query.listingTier === 'string' ? req.query.listingTier.trim() : undefined;
      if (rawTier && rawTier !== 'ALL' && !Object.values(ListingTier).includes(rawTier as ListingTier)) {
        return res.status(400).json({ success: false, message: 'Invalid listingTier filter' });
      }

      const rawUnit = typeof req.query.unit === 'string' ? req.query.unit.trim() : undefined;
      if (rawUnit && rawUnit !== 'ALL' && !Object.values(ProduceUnit).includes(rawUnit as ProduceUnit)) {
        return res.status(400).json({ success: false, message: 'Invalid unit filter' });
      }

      const produce = await geoService.findNearbyProduce({
        lat,
        lng,
        radiusKm,
        crop,
        grade,
        listingTier: rawTier && rawTier !== 'ALL' ? (rawTier as ListingTier) : undefined,
        unit: rawUnit && rawUnit !== 'ALL' ? (rawUnit as ProduceUnit) : undefined,
        verifiedOnly: req.query.verifiedOnly === 'true',
        availableNow: req.query.availableNow === 'true',
      });
      return res.json({ success: true, data: { produce } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get nearby produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const produceId = req.params.id as string;
      if (!isValidUUID(produceId)) {
        return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
      }

      const produce = await produceService.getById(produceId);
      if (!produce) {
        return res.status(404).json({ success: false, message: 'Produce not found' });
      }

      return res.json({ success: true, data: { produce } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get produce by id error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async create(req: Request, res: Response) {
    try {
      const parsed = validateCreateProduceBody((req.body ?? {}) as Record<string, unknown>);
      if ('error' in parsed) {
        return res.status(400).json({ success: false, message: parsed.error });
      }

      const produce = await produceService.create(req.user!.id, req.user!.role, parsed.data, req);
      return res.status(201).json({ success: true, message: 'Produce created successfully', data: { produce } });
    } catch (error: any) {
      if (error.message === 'INVALID_FARM') {
        return res.status(400).json({ success: false, message: 'Invalid or unauthorized farmId' });
      }
      if (error.message === 'FORBIDDEN_DELEGATION') {
        return res.status(403).json({ success: false, message: 'Not authorized to manage listings for this farmer' });
      }
      if (error.message === 'VERIFICATION_REQUIRED_TO_PUBLISH') {
        return res.status(403).json({ success: false, message: 'KYC verification is required before publishing AVAILABLE produce. Save as DRAFT or complete KYC first.' });
      }
      req.log?.error({ err: error }, 'Create produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const produceId = req.params.id as string;
      if (!isValidUUID(produceId)) {
        return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
      }

      const produce = await produceService.update(
        produceId,
        req.user!.id,
        req.user!.role,
        (req.body ?? {}) as Record<string, unknown>,
        req
      );
      return res.json({ success: true, message: 'Produce updated successfully', data: { produce } });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to modify this record' });
      }
      if (error.message === 'VERIFICATION_REQUIRED_TO_PUBLISH') {
        return res.status(403).json({ success: false, message: 'KYC verification is required before publishing AVAILABLE produce.' });
      }
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Update produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async delete(req: Request, res: Response) {
    try {
      const produceId = req.params.id as string;
      if (!isValidUUID(produceId)) {
        return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
      }

      await produceService.delete(produceId, req.user!.id, req.user!.role, req);
      return res.json({ success: true, message: 'Produce deleted successfully' });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Insufficient permissions to delete this record' });
      }
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Delete produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const produceController = new ProduceController();
