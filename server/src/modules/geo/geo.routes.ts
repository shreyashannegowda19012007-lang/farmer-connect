import { Router } from 'express';
import { authenticate } from '../../infra/middleware/auth';
import { geoService } from './geo.service';
import { RankingSortOption } from '../ai/ranking/ranking.service';
import { analyticsService } from '../pilot/analytics.service';
import { isValidCoordinates } from '../../utils/validation';

const router = Router();

// GET /api/geo/corridor?startLat=...&startLng=...&endLat=...&endLng=...&bufferKm=25&crop=...
router.get('/corridor', authenticate, async (req, res) => {
  try {
    const startLat = Number(req.query.startLat);
    const startLng = Number(req.query.startLng);
    const endLat = Number(req.query.endLat);
    const endLng = Number(req.query.endLng);
    const bufferKm = req.query.bufferKm !== undefined ? Number(req.query.bufferKm) : 25;

    if (!isValidCoordinates(startLat, startLng) || !isValidCoordinates(endLat, endLng)) {
      return res.status(400).json({ success: false, message: 'Valid start and end latitude/longitude coordinates are required' });
    }
    if (!Number.isFinite(bufferKm) || bufferKm <= 0 || bufferKm > 500) {
      return res.status(400).json({ success: false, message: 'bufferKm must be a positive number up to 500' });
    }

    const crop = typeof req.query.crop === 'string' && req.query.crop.trim() ? req.query.crop.trim() : undefined;
    const produce = await geoService.findCorridorProduce({
      startLat,
      startLng,
      endLat,
      endLng,
      bufferKm,
      crop,
    });

    res.json({ success: true, data: { produce } });
  } catch (err) {
    req.log?.error({ err }, 'Corridor geo query error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/geo/corridor-search — Phase 3 route corridor search with cached directions, detour & ETA
router.post('/corridor-search', authenticate, async (req, res) => {
  try {
    const {
      originLat,
      originLng,
      destinationLat,
      destinationLng,
      departureTime,
      corridorRadiusKm,
      crop,
      verifiedOnly,
      maxDetourMinutes,
      sortBy,
    } = req.body ?? {};

    const oLat = Number(originLat);
    const oLng = Number(originLng);
    const dLat = Number(destinationLat);
    const dLng = Number(destinationLng);
    const radius = corridorRadiusKm !== undefined ? Number(corridorRadiusKm) : 10;

    if (!isValidCoordinates(oLat, oLng) || !isValidCoordinates(dLat, dLng)) {
      return res.status(400).json({
        success: false,
        message: 'Valid originLat, originLng, destinationLat, and destinationLng are required',
      });
    }
    if (!Number.isFinite(radius) || radius <= 0 || radius > 50) {
      return res.status(400).json({
        success: false,
        message: 'corridorRadiusKm must be between 0.1 and 50 km',
      });
    }

    let parsedDeparture: Date | undefined;
    if (departureTime !== undefined && departureTime !== null && String(departureTime).trim() !== '') {
      parsedDeparture = new Date(String(departureTime));
      if (isNaN(parsedDeparture.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid departureTime timestamp' });
      }
    }

    let parsedMaxDetour: number | undefined;
    if (maxDetourMinutes !== undefined && maxDetourMinutes !== null && maxDetourMinutes !== '') {
      parsedMaxDetour = Number(maxDetourMinutes);
      if (!Number.isFinite(parsedMaxDetour) || parsedMaxDetour < 0) {
        return res.status(400).json({ success: false, message: 'maxDetourMinutes must be a non-negative number' });
      }
    }

    const result = await geoService.adHocCorridorSearch({
      originLat: oLat,
      originLng: oLng,
      destinationLat: dLat,
      destinationLng: dLng,
      departureTime: parsedDeparture,
      corridorRadiusKm: radius,
      crop: typeof crop === 'string' && crop.trim() ? crop.trim() : undefined,
      verifiedOnly: verifiedOnly === true || verifiedOnly === 'true',
      maxDetourMinutes: parsedMaxDetour,
      sortBy: typeof sortBy === 'string' ? (sortBy as RankingSortOption) : 'recommended',
    });

    void analyticsService.trackEvent({
      eventName: 'corridor_searched',
      userId: req.user?.id || null,
      role: req.user?.role || null,
      properties: { corridorRadiusKm: radius, matches: result.produce.length },
      requestId: req.id ? String(req.id) : null,
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    req.log?.error({ err }, 'Post corridor search error');
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
