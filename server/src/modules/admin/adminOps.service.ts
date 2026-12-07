import { Request } from 'express';
import {
  AbuseReportStatus,
  AuditAction,
  DisputeStatus,
  PayoutStatus,
  PaymentStatus,
  Prisma,
  Role,
  SupportTicketPriority,
  SupportTicketStatus,
  VerificationStatus,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { payoutService } from '../settlements/payout.service';

export class AdminOpsService {
  async listUsers(opts?: {
    role?: Role;
    isSuspended?: boolean;
    verificationStatus?: VerificationStatus;
    q?: string;
    limit?: number;
  }) {
    const where: Prisma.UserWhereInput = {};
    if (opts?.role) where.role = opts.role;
    if (typeof opts?.isSuspended === 'boolean') where.isSuspended = opts.isSuspended;
    if (opts?.verificationStatus) where.verificationStatus = opts.verificationStatus;
    if (opts?.q && opts.q.trim()) {
      const q = opts.q.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
      ];
    }

    return await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, Number(opts?.limit) || 100)),
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        location: true,
        verificationStatus: true,
        isSuspended: true,
        suspendedReason: true,
        suspendedAt: true,
        averageRating: true,
        ratingCount: true,
        createdAt: true,
        _count: {
          select: {
            ordersAsBuyer: true,
            ordersAsSupplier: true,
            disputesRaised: true,
          },
        },
      },
    });
  }

  async suspendUser(targetUserId: string, adminId: string, reason: string, req?: Request) {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
      throw new Error('VALIDATION:Suspension reason (>=5 chars) is required');
    }
    if (targetUserId === adminId) {
      throw new Error('VALIDATION:Admins cannot suspend their own account');
    }

    const existing = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!existing) throw new Error('USER_NOT_FOUND');
    if (existing.role === Role.ADMIN) {
      throw new Error('VALIDATION:Admin accounts cannot be suspended via Ops Desk');
    }

    const updated = await prisma.$transaction(async tx => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data: {
          isSuspended: true,
          suspendedReason: cleanReason,
          suspendedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isSuspended: true,
          suspendedReason: true,
          suspendedAt: true,
        },
      });

      // Immediately revoke all active refresh sessions so suspended tokens cannot refresh
      await tx.refreshToken.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      return user;
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.USER_SUSPENDED,
      entityType: 'User',
      entityId: targetUserId,
      metadata: { reason: cleanReason },
      req,
    });

    return updated;
  }

  async reactivateUser(targetUserId: string, adminId: string, req?: Request) {
    const existing = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!existing) throw new Error('USER_NOT_FOUND');

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: {
        isSuspended: false,
        suspendedReason: null,
        suspendedAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isSuspended: true,
        suspendedReason: true,
        suspendedAt: true,
      },
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.USER_REACTIVATED,
      entityType: 'User',
      entityId: targetUserId,
      metadata: {},
      req,
    });

    return updated;
  }

  async holdPayout(payoutId: string, adminId: string, reason: string, req?: Request) {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
      throw new Error('VALIDATION:Hold reason (>=5 chars) is required');
    }

    const payout = await prisma.farmerPayout.findUnique({ where: { id: payoutId } });
    if (!payout) throw new Error('PAYOUT_NOT_FOUND');
    if (payout.status === PayoutStatus.TRANSFERRED || payout.status === PayoutStatus.REVERSED) {
      throw new Error(`PAYOUT_CANNOT_BE_HELD:${payout.status}`);
    }

    const updated = await prisma.farmerPayout.update({
      where: { id: payoutId },
      data: { status: PayoutStatus.ON_HOLD, failureReason: cleanReason },
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.PAYOUT_HELD,
      entityType: 'FarmerPayout',
      entityId: payoutId,
      metadata: { orderId: payout.orderId, reason: cleanReason },
      req,
    });

    await enqueueNotification({
      type: 'PAYOUT_HELD',
      orderId: payout.orderId,
      recipientId: payout.farmerId,
      message: `Your payout for order ${payout.orderId.slice(0, 8)} was placed on hold: ${cleanReason}`,
      payload: { payoutId, orderId: payout.orderId },
    });

    return updated;
  }

  async approvePayout(payoutId: string, adminId: string, executeNow: boolean, req?: Request) {
    const payout = await prisma.farmerPayout.findUnique({ where: { id: payoutId } });
    if (!payout) throw new Error('PAYOUT_NOT_FOUND');
    if (payout.status === PayoutStatus.TRANSFERRED) {
      return payout;
    }
    if (payout.status === PayoutStatus.REVERSED) {
      throw new Error('PAYOUT_REVERSED');
    }

    const openDisputes = await prisma.dispute.count({
      where: {
        orderId: payout.orderId,
        status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.AWAITING_EVIDENCE] },
      },
    });
    if (openDisputes > 0) {
      throw new Error('PAYOUT_HELD_BY_DISPUTE');
    }

    const scheduled = await prisma.farmerPayout.update({
      where: { id: payoutId },
      data: { status: PayoutStatus.SCHEDULED, failureReason: null },
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.PAYOUT_APPROVED,
      entityType: 'FarmerPayout',
      entityId: payoutId,
      metadata: { orderId: payout.orderId, executeNow },
      req,
    });

    if (executeNow) {
      return await payoutService.executePayoutTransfer(payoutId, adminId, Role.ADMIN, req, {
        allowUnhold: true,
      });
    }
    return scheduled;
  }

  async getOpsOverview() {
    const [
      openDisputesCount,
      openSupportTicketsCount,
      urgentSupportTicketsCount,
      openAbuseReportsCount,
      pendingKycCount,
      heldPayoutAgg,
      suspendedUsersCount,
      capturedAgg,
      lastReconciliationRun,
    ] = await Promise.all([
      prisma.dispute.count({
        where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.AWAITING_EVIDENCE] } },
      }),
      prisma.supportTicket.count({
        where: { status: { in: [SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.WAITING_ON_USER] } },
      }),
      prisma.supportTicket.count({
        where: {
          status: { in: [SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.WAITING_ON_USER] },
          priority: { in: [SupportTicketPriority.HIGH, SupportTicketPriority.URGENT] },
        },
      }),
      prisma.abuseReport.count({
        where: { status: { in: [AbuseReportStatus.OPEN, AbuseReportStatus.REVIEWING] } },
      }),
      prisma.user.count({ where: { role: Role.FARMER, verificationStatus: VerificationStatus.PENDING } }),
      prisma.farmerPayout.aggregate({
        where: { status: PayoutStatus.ON_HOLD },
        _count: { _all: true },
        _sum: { grossAmountPaise: true, netPayoutPaise: true },
      }),
      prisma.user.count({ where: { isSuspended: true } }),
      prisma.payment.aggregate({
        where: { status: { in: [PaymentStatus.CAPTURED, PaymentStatus.REFUNDED] } },
        _sum: { amount: true, refundedAmountPaise: true },
      }),
      prisma.reconciliationRun.findFirst({ orderBy: { runDate: 'desc' } }),
    ]);

    const grossGmvPaise = capturedAgg._sum.amount ?? 0;
    const refundedPaise = capturedAgg._sum.refundedAmountPaise ?? 0;

    return {
      openDisputesCount,
      openSupportTicketsCount,
      urgentSupportTicketsCount,
      openAbuseReportsCount,
      pendingKycCount,
      heldPayoutsCount: heldPayoutAgg._count._all,
      heldPayoutsPaise: heldPayoutAgg._sum.netPayoutPaise ?? 0,
      suspendedUsersCount,
      grossGmvPaise,
      netGmvPaise: Math.max(0, grossGmvPaise - refundedPaise),
      lastReconciliationRun,
    };
  }
}

export const adminOpsService = new AdminOpsService();
