import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { matchesService, PROTOTYPE_METADATA } from './matches.service';
import { RankingSortOption } from '../ai/ranking/ranking.service';

const router = Router();

router.get('/', authenticate, authorize(['BUYER', 'FARMER', 'FPO', 'ADMIN']), async (req, res) => {
  try {
    const sortBy = typeof req.query.sortBy === 'string' ? (req.query.sortBy as RankingSortOption) : 'recommended';
    const result = await matchesService.getMatchesForUser(req.user!.id, req.user!.role, sortBy);
    res.json({
      success: true,
      data: { matches: result.matches, ...PROTOTYPE_METADATA },
      message: result.message,
    });
  } catch (error) {
    req.log?.error({ err: error }, 'Get matches error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
