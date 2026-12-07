import { Request } from 'express';
import { AbuseReportStatus, AuditAction, OrderStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';

const ELIGIBLE_REVIEW_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

export class ReviewsService {
  async recomputeUserRatingInTx(tx: Prisma.TransactionClient, userId: string) {
    const agg = await tx.review.aggregate({
      where: { revieweeId: userId, isHidden: false },
      _avg: { rating: true },
      _count: { rating: true },
    });

    const ratingCount = agg._count.rating;
    const averageRating = ratingCount > 0 ? Number((agg._avg.rating ?? 0).toFixed(2)) : 0;

    await tx.user.update({
      where: { id: userId },
      data: { averageRating, ratingCount },
    });

    return { averageRating, ratingCount };
  }

  async createOrderReview(
    orderId: string,
    reviewerId: string,
    role: Role,
    input: { rating: number; comment?: string; tags?: string[] },
    req?: Request
  ) {
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new Error('VALIDATION:rating must be an integer between 1 and 5');
    }
    const cleanComment = typeof input.comment === 'string' ? input.comment.trim() : '';
    if (cleanComment.length > 1000) {
      throw new Error('VALIDATION:comment must be 1000 characters or fewer');
    }

    let cleanTags: string[] = [];
    if (input.tags !== undefined) {
      if (!Array.isArray(input.tags) || input.tags.length > 6) {
        throw new Error('VALIDATION:tags must be an array of at most 6 labels');
      }
      cleanTags = input.tags
        .map(t => String(t).trim())
        .filter(Boolean)
        .slice(0, 6);
    }

    return await prisma.$transaction(async tx => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          produce: { select: { id: true, managedByFpoId: true } },
        },
      });
      if (!order) throw new Error('ORDER_NOT_FOUND');

      const isBuyer = order.buyerId === reviewerId;
      const isSupplier = order.supplierId === reviewerId;
      const isDelegatedFpo = role === Role.FPO && order.produce?.managedByFpoId === reviewerId;

      if (!isBuyer && !isSupplier && !isDelegatedFpo) {
        throw new Error('FORBIDDEN');
      }

      if (!ELIGIBLE_REVIEW_STATUSES.includes(order.status)) {
        throw new Error('ORDER_NOT_COMPLETED');
      }

      const existing = await tx.review.findUnique({
        where: { orderId_reviewerId: { orderId, reviewerId } },
      });
      if (existing) {
        throw new Error('DUPLICATE_REVIEW');
      }

      const revieweeId = isBuyer ? order.supplierId : order.buyerId;
      if (revieweeId === reviewerId) {
        throw new Error('VALIDATION:Cannot review yourself');
      }

      const review = await tx.review.create({
        data: {
          orderId,
          reviewerId,
          revieweeId,
          produceId: order.produceId,
          rating: input.rating,
          comment: cleanComment || null,
          tags: cleanTags,
        },
        include: {
          reviewer: { select: { id: true, name: true, role: true } },
          reviewee: { select: { id: true, name: true, role: true } },
        },
      });

      const aggregate = await this.recomputeUserRatingInTx(tx, revieweeId);

      await auditService.record({
        actorId: reviewerId,
        actorRole: role,
        action: AuditAction.REVIEW_CREATED,
        entityType: 'Review',
        entityId: review.id,
        metadata: {
          orderId,
          revieweeId,
          rating: input.rating,
          newAverageRating: aggregate.averageRating,
          newRatingCount: aggregate.ratingCount,
        },
        req,
      });

      return { review, aggregate };
    });
  }

  async getOrderReviews(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { produce: { select: { managedByFpoId: true } } },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');

    const isDelegatedFpo = role === Role.FPO && order.produce?.managedByFpoId === userId;
    if (order.buyerId !== userId && order.supplierId !== userId && !isDelegatedFpo && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const reviews = await prisma.review.findMany({
      where: {
        orderId,
        ...(role === Role.ADMIN ? {} : { isHidden: false }),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        reviewer: { select: { id: true, name: true, role: true } },
        reviewee: { select: { id: true, name: true, role: true } },
      },
    });
    return { reviews };
  }

  async getUserPublicReviews(userId: string, limit = 25) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        role: true,
        averageRating: true,
        ratingCount: true,
        verificationStatus: true,
      },
    });
    if (!user) throw new Error('USER_NOT_FOUND');

    const reviews = await prisma.review.findMany({
      where: { revieweeId: userId, isHidden: false },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, Number(limit) || 25)),
      include: {
        reviewer: { select: { id: true, name: true, role: true } },
        produce: { select: { id: true, crop: true } },
      },
    });

    return { user, reviews };
  }

  async listAllReviewsAdmin(opts?: { isHidden?: boolean; limit?: number }) {
    const where: Prisma.ReviewWhereInput = {};
    if (typeof opts?.isHidden === 'boolean') {
      where.isHidden = opts.isHidden;
    }

    return await prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, Number(opts?.limit) || 50)),
      include: {
        reviewer: { select: { id: true, name: true, role: true } },
        reviewee: { select: { id: true, name: true, role: true, averageRating: true, ratingCount: true } },
        produce: { select: { id: true, crop: true } },
      },
    });
  }

  async moderateReview(reviewId: string, adminId: string, isHidden: boolean, req?: Request) {
    return await prisma.$transaction(async tx => {
      const existing = await tx.review.findUnique({ where: { id: reviewId } });
      if (!existing) throw new Error('REVIEW_NOT_FOUND');

      const review = await tx.review.update({
        where: { id: reviewId },
        data: { isHidden, moderatedById: adminId },
      });

      const aggregate = await this.recomputeUserRatingInTx(tx, existing.revieweeId);

      await auditService.record({
        actorId: adminId,
        actorRole: Role.ADMIN,
        action: AuditAction.REVIEW_MODERATED,
        entityType: 'Review',
        entityId: reviewId,
        metadata: {
          isHidden,
          revieweeId: existing.revieweeId,
          newAverageRating: aggregate.averageRating,
          newRatingCount: aggregate.ratingCount,
        },
        req,
      });

      return { review, aggregate };
    });
  }

  async createAbuseReport(
    reporterId: string,
    role: Role,
    input: {
      reportedUserId?: string;
      orderId?: string;
      reviewId?: string;
      chatMessageId?: string;
      category: string;
      details: string;
    },
    req?: Request
  ) {
    const category = String(input.category || '').trim();
    const details = String(input.details || '').trim();
    if (!category || category.length > 80) {
      throw new Error('VALIDATION:category is required (max 80 chars)');
    }
    if (details.length < 5 || details.length > 2000) {
      throw new Error('VALIDATION:details must be between 5 and 2000 characters');
    }
    if (!input.reportedUserId && !input.orderId && !input.reviewId && !input.chatMessageId) {
      throw new Error('VALIDATION:At least one target reference (reportedUserId, orderId, reviewId, or chatMessageId) is required');
    }

    if (input.chatMessageId) {
      const msg = await prisma.chatMessage.findUnique({ where: { id: input.chatMessageId } });
      if (!msg) throw new Error('TARGET_NOT_FOUND:Chat message not found');
    }
    if (input.reviewId) {
      const rev = await prisma.review.findUnique({ where: { id: input.reviewId } });
      if (!rev) throw new Error('TARGET_NOT_FOUND:Review not found');
    }
    if (input.orderId) {
      const ord = await prisma.order.findUnique({ where: { id: input.orderId } });
      if (!ord) throw new Error('TARGET_NOT_FOUND:Order not found');
    }

    const report = await prisma.abuseReport.create({
      data: {
        reporterId,
        reportedUserId: input.reportedUserId || null,
        orderId: input.orderId || null,
        reviewId: input.reviewId || null,
        chatMessageId: input.chatMessageId || null,
        category,
        details,
        status: AbuseReportStatus.OPEN,
      },
      include: {
        reporter: { select: { id: true, name: true, role: true } },
        reportedUser: { select: { id: true, name: true, role: true } },
      },
    });

    await auditService.record({
      actorId: reporterId,
      actorRole: role,
      action: AuditAction.ABUSE_REPORT_CREATED,
      entityType: 'AbuseReport',
      entityId: report.id,
      metadata: {
        category,
        reportedUserId: report.reportedUserId,
        orderId: report.orderId,
        reviewId: report.reviewId,
        chatMessageId: report.chatMessageId,
      },
      req,
    });

    return report;
  }

  async listAbuseReportsAdmin(opts?: { status?: AbuseReportStatus; limit?: number }) {
    const where: Prisma.AbuseReportWhereInput = {};
    if (opts?.status) {
      where.status = opts.status;
    }

    return await prisma.abuseReport.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, Number(opts?.limit) || 50)),
      include: {
        reporter: { select: { id: true, name: true, role: true } },
        reportedUser: { select: { id: true, name: true, role: true, isSuspended: true } },
        order: { select: { id: true, status: true } },
        review: { select: { id: true, rating: true, comment: true, isHidden: true } },
        chatMessage: { select: { id: true, body: true, originalRedacted: true } },
      },
    });
  }

  async resolveAbuseReportAdmin(
    reportId: string,
    adminId: string,
    input: { status: AbuseReportStatus; resolutionNote?: string }
  ) {
    const existing = await prisma.abuseReport.findUnique({ where: { id: reportId } });
    if (!existing) throw new Error('REPORT_NOT_FOUND');

    return await prisma.abuseReport.update({
      where: { id: reportId },
      data: {
        status: input.status,
        resolutionNote: input.resolutionNote?.trim() || null,
        resolvedById: adminId,
        resolvedAt: new Date(),
      },
    });
  }
}

export const reviewsService = new ReviewsService();
