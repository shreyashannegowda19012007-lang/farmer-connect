import { Router } from 'express';
import { Role } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { uploadMiddleware } from '../media/media.routes';
import { isValidUUID } from '../../utils/validation';
import { qualityService } from './quality/quality.service';
import { forecastingService } from './forecasting/forecasting.service';
import { assistantService } from './assistant/assistant.service';
import { recommendationsService } from './recommendations/recommendations.service';
import { aiEvaluationService } from './evaluation/evaluation.service';

export const aiRouter = Router();
export const recommendationsRouter = Router();
export const adminAiRouter = Router();

// --- AI Quality Vision Grading ---
aiRouter.post(
  '/quality/assess',
  authenticate,
  authorize([Role.FARMER, Role.FPO, Role.ADMIN]),
  uploadMiddleware.single('image'),
  async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ success: false, message: 'Image file ("image") is required' });
      }
      const produceId =
        typeof req.body?.produceId === 'string' && req.body.produceId.trim()
          ? req.body.produceId.trim()
          : undefined;
      if (produceId && !isValidUUID(produceId)) {
        return res.status(400).json({ success: false, message: 'Invalid produceId format' });
      }

      const result = await qualityService.assessProduceImage(
        req.user!.id,
        req.user!.role,
        {
          buffer: file.buffer,
          originalName: file.originalname,
          cropHint: typeof req.body?.cropHint === 'string' ? req.body.cropHint : undefined,
          produceId,
        },
        req
      );
      return res.status(201).json({ success: true, data: result });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
      }
      if (msg === 'PRODUCE_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Produce not found' });
      }
      if (msg === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
      req.log?.error({ err }, 'Quality assessment failed');
      return res.status(500).json({ success: false, message: 'Quality assessment error' });
    }
  }
);

aiRouter.get('/quality/history', authenticate, async (req, res) => {
  try {
    const assessments = await qualityService.getHistory(req.user!.id);
    return res.json({ success: true, data: { assessments } });
  } catch (err) {
    req.log?.error({ err }, 'Quality history error');
    return res.status(500).json({ success: false, message: 'Failed to load assessment history' });
  }
});

aiRouter.patch(
  '/quality/:id/ground-truth',
  authenticate,
  authorize([Role.ADMIN]),
  async (req, res) => {
    try {
      const assessmentId = req.params.id as string;
      if (!isValidUUID(assessmentId)) {
        return res.status(400).json({ success: false, message: 'Invalid assessment ID format' });
      }
      const updated = await qualityService.recordGroundTruth(
        assessmentId,
        String(req.body?.groundTruthGrade || ''),
        req.user!.id,
        req.user!.role,
        req
      );
      return res.json({ success: true, data: { assessment: updated } });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
      }
      if (msg === 'ASSESSMENT_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Quality assessment not found' });
      }
      return res.status(500).json({ success: false, message: 'Failed to record ground truth' });
    }
  }
);

// --- Price Guidance & Demand Forecasting ---
aiRouter.get('/price-guidance', authenticate, async (req, res) => {
  try {
    const crop = typeof req.query.crop === 'string' && req.query.crop.trim() ? req.query.crop.trim() : 'Tomato';
    const grade = typeof req.query.grade === 'string' ? req.query.grade : 'A';
    const region = typeof req.query.region === 'string' && req.query.region.trim() ? req.query.region.trim() : undefined;
    const data = await forecastingService.getPriceGuidance(
      { crop, grade, region },
      req.user!.id,
      req.user!.role,
      req
    );
    res.setHeader('Cache-Control', 'private, max-age=60, stale-while-revalidate=120');
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Price guidance error');
    return res.status(500).json({ success: false, message: 'Failed to compute price guidance' });
  }
});

aiRouter.get('/demand-forecast', authenticate, async (req, res) => {
  try {
    const crop = typeof req.query.crop === 'string' && req.query.crop.trim() ? req.query.crop.trim() : 'Tomato';
    const horizonDays = req.query.horizonDays ? Number(req.query.horizonDays) : 14;
    const corridorCode =
      typeof req.query.corridorCode === 'string' && req.query.corridorCode.trim()
        ? req.query.corridorCode.trim()
        : 'BLR_MYS_NH275';
    const data = await forecastingService.getDemandForecast(
      { crop, horizonDays, corridorCode },
      req.user!.id,
      req.user!.role,
      req
    );
    return res.json({ success: true, data });
  } catch (err) {
    req.log?.error({ err }, 'Demand forecast error');
    return res.status(500).json({ success: false, message: 'Failed to generate demand forecast' });
  }
});

// --- Grounded Context-Aware Chat Assistant ---
aiRouter.post('/assistant/chat', authenticate, async (req, res) => {
  try {
    const conversationId =
      typeof req.body?.conversationId === 'string' && req.body.conversationId.trim()
        ? req.body.conversationId.trim()
        : undefined;
    if (conversationId && !isValidUUID(conversationId)) {
      return res.status(400).json({ success: false, message: 'Invalid conversationId format' });
    }
    const result = await assistantService.sendChat(req.user!.id, req.user!.role, {
      message: String(req.body?.message || ''),
      conversationId,
    });
    return res.json({ success: true, data: result });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('VALIDATION:')) {
      return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
    }
    if (msg === 'FORBIDDEN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    req.log?.error({ err }, 'Assistant chat error');
    return res.status(500).json({ success: false, message: 'Assistant chat error' });
  }
});

aiRouter.get('/assistant/conversations', authenticate, async (req, res) => {
  try {
    const conversations = await assistantService.listConversations(req.user!.id);
    return res.json({ success: true, data: { conversations } });
  } catch (err) {
    req.log?.error({ err }, 'Assistant history error');
    return res.status(500).json({ success: false, message: 'Failed to load assistant conversations' });
  }
});

// --- Personalised Recommendations ---
recommendationsRouter.use(authenticate);

recommendationsRouter.get('/mine', async (req, res) => {
  try {
    const recommendations = await recommendationsService.getMyRecommendations(req.user!.id, req.user!.role);
    return res.json({ success: true, data: { recommendations } });
  } catch (err) {
    req.log?.error({ err }, 'Fetch recommendations error');
    return res.status(500).json({ success: false, message: 'Failed to load recommendations' });
  }
});

recommendationsRouter.post('/:id/dismiss', async (req, res) => {
  try {
    if (!isValidUUID(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid recommendation ID' });
    }
    const recommendation = await recommendationsService.dismiss(req.params.id, req.user!.id);
    return res.json({ success: true, data: { recommendation } });
  } catch (err: any) {
    if (err?.message === 'RECOMMENDATION_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Recommendation not found' });
    }
    if (err?.message === 'FORBIDDEN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    return res.status(500).json({ success: false, message: 'Failed to dismiss recommendation' });
  }
});

recommendationsRouter.post('/:id/click', async (req, res) => {
  try {
    if (!isValidUUID(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid recommendation ID' });
    }
    const recommendation = await recommendationsService.markClicked(req.params.id, req.user!.id);
    return res.json({ success: true, data: { recommendation } });
  } catch (err: any) {
    if (err?.message === 'RECOMMENDATION_NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Recommendation not found' });
    }
    if (err?.message === 'FORBIDDEN') {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }
    return res.status(500).json({ success: false, message: 'Failed to record recommendation click' });
  }
});

// --- Admin AI Evaluation & Recommendation Digest Dispatch ---
adminAiRouter.use(authenticate, authorize([Role.ADMIN]));

adminAiRouter.post('/evaluate', async (req, res) => {
  try {
    const result = await aiEvaluationService.runFullEvaluation(req.user!.id, req.user!.role, req);
    return res.status(201).json({ success: true, data: result });
  } catch (err) {
    req.log?.error({ err }, 'AI evaluation error');
    return res.status(500).json({ success: false, message: 'Failed to evaluate AI models' });
  }
});

adminAiRouter.get('/evaluations', async (req, res) => {
  try {
    const result = await aiEvaluationService.listRecentEvaluations();
    return res.json({ success: true, data: result });
  } catch (err) {
    req.log?.error({ err }, 'List AI evaluations error');
    return res.status(500).json({ success: false, message: 'Failed to fetch AI evaluations' });
  }
});

adminAiRouter.post('/recommendations/dispatch', async (req, res) => {
  try {
    const result = await recommendationsService.dispatchBatchDigests();
    return res.json({ success: true, data: result });
  } catch (err) {
    req.log?.error({ err }, 'Recommendation dispatch error');
    return res.status(500).json({ success: false, message: 'Failed to dispatch recommendation digests' });
  }
});
