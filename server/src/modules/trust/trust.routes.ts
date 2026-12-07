import { Router } from 'express';
import { AbuseReportStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { reviewsService } from './reviews.service';

export const orderReviewsRouter = Router();
export const userReviewsRouter = Router();
export const reportsRouter = Router();
export const adminTrustRouter = Router();

function mapTrustError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (
    msg === 'ORDER_NOT_FOUND' ||
    msg === 'USER_NOT_FOUND' ||
    msg === 'REVIEW_NOT_FOUND' ||
    msg === 'REPORT_NOT_FOUND' ||
    msg.startsWith('TARGET_NOT_FOUND:')
  ) {
    return res.status(404).json({ success: false, message: msg.replace('TARGET_NOT_FOUND:', '') || 'Resource not found' });
  }
  if (msg === 'FORBIDDEN') {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  if (msg === 'ORDER_NOT_COMPLETED') {
    return res.status(409).json({
      success: false,
      code: 'ORDER_NOT_COMPLETED',
      message: 'Reviews can only be submitted after DELIVERED or PICKED_UP completion',
    });
  }
  if (msg === 'DUPLICATE_REVIEW') {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_REVIEW',
      message: 'You have already submitted a review for this order',
    });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

orderReviewsRouter.use(authenticate);

orderReviewsRouter.get('/:orderId/reviews', async (req, res) => {
  try {
    const data = await reviewsService.getOrderReviews(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role
    );
    return res.json({ success: true, data });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to fetch order reviews');
  }
});

orderReviewsRouter.post('/:orderId/reviews', async (req, res) => {
  try {
    const data = await reviewsService.createOrderReview(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role,
      {
        rating: Number(req.body?.rating),
        comment: req.body?.comment,
        tags: req.body?.tags,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: 'Review submitted',
      data,
    });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to submit review');
  }
});

userReviewsRouter.get('/:userId/reviews', async (req, res) => {
  try {
    const data = await reviewsService.getUserPublicReviews(
      String(req.params.userId),
      req.query.limit ? Number(req.query.limit) : 25
    );
    return res.json({ success: true, data });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to fetch user reviews');
  }
});

reportsRouter.use(authenticate);
reportsRouter.post('/', async (req, res) => {
  try {
    const report = await reviewsService.createAbuseReport(
      req.user!.id,
      req.user!.role,
      {
        reportedUserId: req.body?.reportedUserId,
        orderId: req.body?.orderId,
        reviewId: req.body?.reviewId,
        chatMessageId: req.body?.chatMessageId,
        category: req.body?.category,
        details: req.body?.details,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: 'Abuse report logged for Admin review',
      data: { report },
    });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to create abuse report');
  }
});

adminTrustRouter.use(authenticate, authorize(['ADMIN']));

adminTrustRouter.get('/reviews', async (req, res) => {
  try {
    const isHidden =
      req.query.isHidden === 'true' ? true : req.query.isHidden === 'false' ? false : undefined;
    const reviews = await reviewsService.listAllReviewsAdmin({
      isHidden,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    return res.json({ success: true, data: { reviews } });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to fetch reviews');
  }
});

adminTrustRouter.patch('/reviews/:id/moderate', async (req, res) => {
  try {
    if (typeof req.body?.isHidden !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isHidden boolean is required' });
    }
    const data = await reviewsService.moderateReview(
      String(req.params.id),
      req.user!.id,
      req.body.isHidden,
      req
    );
    return res.json({
      success: true,
      message: `Review ${req.body.isHidden ? 'hidden' : 'restored'}`,
      data,
    });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to moderate review');
  }
});

adminTrustRouter.get('/reports', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus && Object.values(AbuseReportStatus).includes(rawStatus as AbuseReportStatus)
        ? (rawStatus as AbuseReportStatus)
        : undefined;
    const reports = await reviewsService.listAbuseReportsAdmin({
      status,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    return res.json({ success: true, data: { reports } });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to list abuse reports');
  }
});

adminTrustRouter.patch('/reports/:id', async (req, res) => {
  try {
    const rawStatus = String(req.body?.status || '').toUpperCase();
    if (!Object.values(AbuseReportStatus).includes(rawStatus as AbuseReportStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid AbuseReportStatus' });
    }
    const report = await reviewsService.resolveAbuseReportAdmin(String(req.params.id), req.user!.id, {
      status: rawStatus as AbuseReportStatus,
      resolutionNote: req.body?.resolutionNote,
    });
    return res.json({ success: true, message: 'Abuse report updated', data: { report } });
  } catch (err) {
    return mapTrustError(res, err, 'Failed to update abuse report');
  }
});
