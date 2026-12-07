import { Request } from 'express';
import { AuditAction, DisputeStatus, OrderStatus, PayoutStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { getStorageProvider } from '../../infra/storage/storageFactory';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';

const TERMINAL_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.DELIVERED,
  OrderStatus.PICKED_UP,
  OrderStatus.CANCELLED,
  OrderStatus.NO_SHOW,
];

const ACTIVE_DISPUTE_STATUSES: DisputeStatus[] = [
  DisputeStatus.OPEN,
  DisputeStatus.UNDER_REVIEW,
  DisputeStatus.AWAITING_EVIDENCE,
];

const UNSETTLED_PAYOUT_STATUSES: PayoutStatus[] = [
  PayoutStatus.SCHEDULED,
  PayoutStatus.PROCESSING,
  PayoutStatus.ON_HOLD,
];

export class PrivacyService {
  async exportMyData(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        phoneVerified: true,
        name: true,
        location: true,
        role: true,
        verificationStatus: true,
        averageRating: true,
        ratingCount: true,
        betaInviteCodeUsed: true,
        consentAcceptedAt: true,
        consentVersion: true,
        createdAt: true,
        farmerProfile: {
          select: {
            displayName: true,
            preferredLanguage: true,
            village: true,
            district: true,
            state: true,
            pincode: true,
            bankAccountLast4: true,
            panMasked: true,
            kycSubmittedAt: true,
            kycReviewedAt: true,
          },
        },
        travellerProfile: {
          select: {
            displayName: true,
            preferredLanguage: true,
            defaultVehicleType: true,
            vehicleNumber: true,
          },
        },
        notificationPreference: true,
      },
    });
    if (!user) throw new Error('USER_NOT_FOUND');

    const [farms, orders, reviewsWritten, reviewsReceived, disputes, supportTickets] =
      await Promise.all([
        prisma.farm.findMany({
          where: { ownerId: userId },
          select: { id: true, name: true, address: true, verificationStatus: true, createdAt: true },
        }),
        prisma.order.findMany({
          where: { OR: [{ buyerId: userId }, { supplierId: userId }] },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            status: true,
            fulfillmentMode: true,
            agreedQuantity: true,
            agreedPrice: true,
            createdAt: true,
            produce: { select: { crop: true, unit: true } },
          },
        }),
        prisma.review.findMany({
          where: { reviewerId: userId },
          select: { id: true, orderId: true, rating: true, comment: true, createdAt: true },
        }),
        prisma.review.findMany({
          where: { revieweeId: userId, isHidden: false },
          select: { id: true, orderId: true, rating: true, comment: true, createdAt: true },
        }),
        prisma.dispute.findMany({
          where: { OR: [{ raisedById: userId }, { againstUserId: userId }] },
          select: {
            id: true,
            disputeCode: true,
            orderId: true,
            reason: true,
            status: true,
            description: true,
            resolvedRefundPaise: true,
            createdAt: true,
            timeline: {
              where: { isInternal: false },
              orderBy: { createdAt: 'asc' },
              select: { eventType: true, note: true, createdAt: true },
            },
          },
        }),
        prisma.supportTicket.findMany({
          where: { userId },
          select: {
            id: true,
            ticketCode: true,
            subject: true,
            category: true,
            priority: true,
            status: true,
            createdAt: true,
            messages: {
              where: { isInternalNote: false },
              orderBy: { createdAt: 'asc' },
              select: { body: true, createdAt: true },
            },
          },
        }),
      ]);

    return {
      exportedAt: new Date().toISOString(),
      regulation: 'India Digital Personal Data Protection Act (DPDP) Export',
      retentionNotice:
        'Tax invoices, escrow ledger entries, and immutable financial audit records are preserved for statutory compliance even after PII erasure.',
      user,
      farms,
      orders,
      reviewsWritten,
      reviewsReceived,
      disputes,
      supportTickets,
    };
  }

  async deleteMyAccount(
    userId: string,
    role: Role,
    input: { confirmation: string; reason?: string },
    req?: Request
  ) {
    if (role === Role.ADMIN) {
      throw new Error('VALIDATION:Admin accounts cannot be self-deleted');
    }
    if (String(input.confirmation || '').trim() !== 'DELETE') {
      throw new Error('VALIDATION:Confirmation must match exact string "DELETE"');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        farmerProfile: {
          include: { documents: { select: { id: true, storageKey: true } } },
        },
      },
    });
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.deletedAt || user.anonymizedAt) {
      throw new Error('ACCOUNT_ALREADY_DELETED');
    }

    const [activeOrdersCount, activeDisputesCount, unsettledPayoutsCount] = await Promise.all([
      prisma.order.count({
        where: {
          OR: [{ buyerId: userId }, { supplierId: userId }],
          status: { notIn: TERMINAL_ORDER_STATUSES },
        },
      }),
      prisma.dispute.count({
        where: {
          OR: [{ raisedById: userId }, { againstUserId: userId }],
          status: { in: ACTIVE_DISPUTE_STATUSES },
        },
      }),
      prisma.farmerPayout.count({
        where: {
          farmerId: userId,
          status: { in: UNSETTLED_PAYOUT_STATUSES },
        },
      }),
    ]);

    if (activeOrdersCount > 0 || activeDisputesCount > 0 || unsettledPayoutsCount > 0) {
      await auditService.record({
        actorId: userId,
        actorRole: role,
        action: AuditAction.ACCOUNT_DELETION_BLOCKED,
        entityType: 'User',
        entityId: userId,
        metadata: { activeOrdersCount, activeDisputesCount, unsettledPayoutsCount },
        req,
      });
      throw new Error(
        `ACCOUNT_DELETION_BLOCKED:Complete or settle ${activeOrdersCount} active order(s), ${activeDisputesCount} open dispute(s), and ${unsettledPayoutsCount} pending payout(s) before deleting your account.`
      );
    }

    // Best-effort purge of private KYC files from storage
    if (user.farmerProfile?.documents.length) {
      const storage = getStorageProvider();
      for (const doc of user.farmerProfile.documents) {
        if (doc.storageKey && !doc.storageKey.startsWith('REDACTED')) {
          await storage.deleteObject('PRIVATE', doc.storageKey).catch(() => {});
        }
      }
    }

    const now = new Date();
    const anonymizedEmail = `deleted_${userId}@anonymized.local`;

    await prisma.$transaction(async tx => {
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.deviceToken.updateMany({
        where: { userId },
        data: { isActive: false },
      });

      if (user.farmerProfile) {
        await tx.kycDocument.updateMany({
          where: { farmerProfileId: user.farmerProfile.id },
          data: {
            storageKey: 'REDACTED_DELETED',
            checksumSha256: '0'.repeat(64),
          },
        });

        await tx.farmerProfile.update({
          where: { id: user.farmerProfile.id },
          data: {
            displayName: 'Deleted Farmer',
            upiId: null,
            bankAccountLast4: null,
            ifscCode: null,
            panMasked: null,
            razorpayLinkedAccountId: null,
            payoutsEnabled: false,
          },
        });
      }

      await tx.travellerProfile.updateMany({
        where: { userId },
        data: {
          displayName: 'Deleted Traveller',
          vehicleNumber: null,
          emergencyContact: null,
        },
      });

      // Mark open AVAILABLE produce items from this deleted farmer EXPIRED
      await tx.produce.updateMany({
        where: { supplierId: userId, status: 'AVAILABLE' },
        data: { status: 'EXPIRED', quantity: 0 },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          email: anonymizedEmail,
          phone: null,
          phoneVerified: false,
          passwordHash: 'DELETED',
          name: 'Deleted User',
          location: 'Redacted',
          latitude: null,
          longitude: null,
          deletedAt: now,
          anonymizedAt: now,
        },
      });

      await tx.$executeRaw`
        UPDATE "User" SET "locationGeo" = NULL WHERE "id" = ${userId}
      `;
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.ACCOUNT_DELETION_COMPLETED,
      entityType: 'User',
      entityId: userId,
      metadata: {
        reason: input.reason?.trim() || 'USER_REQUESTED',
        financialRecordsPreserved: true,
      },
      req,
    });

    await analyticsService.trackEvent({
      eventName: 'account_deleted',
      userId,
      role,
      entityType: 'User',
      entityId: userId,
      requestId: (req as any)?.requestId,
    });

    return {
      status: 'COMPLETED',
      deletedAt: now.toISOString(),
      message: 'Account PII erased and anonymized. Statutory financial and escrow ledger records preserved.',
    };
  }
}

export const privacyService = new PrivacyService();
