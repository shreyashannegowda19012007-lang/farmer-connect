import { Router } from 'express';
import { authenticate } from '../../infra/middleware/auth';
import { geoService } from './geo.service';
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

export default router;
