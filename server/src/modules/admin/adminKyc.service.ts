import { Request } from 'express';
import { AuditAction, KycDocumentStatus, Role, VerificationStatus } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { getStorageProvider } from '../../infra/storage/storageFactory';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';

export class AdminKycService {
  async listQueue(params: { status?: VerificationStatus; page: number; limit: number }) {
    const where = {
      role: { in: [Role.FARMER, Role.FPO] },
      ...(params.status ? { verificationStatus: params.status } : {}),
    };

    const [farmers, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          phoneVerified: true,
          location: true,
          latitude: true,
          longitude: true,
          role: true,
          verificationStatus: true,
          createdAt: true,
          updatedAt: true,
          farmerProfile: {
            select: {
              id: true,
              displayName: true,
              preferredLanguage: true,
              village: true,
              district: true,
              state: true,
              pincode: true,
              upiId: true,
              bankAccountLast4: true,
              ifscCode: true,
              kycProviderRef: true,
              kycSubmittedAt: true,
              kycReviewedAt: true,
              kycRejectionReason: true,
              documents: {
                orderBy: { createdAt: 'desc' },
                select: {
                  id: true,
                  docType: true,
                  mimeType: true,
                  fileSizeBytes: true,
                  status: true,
                  reviewerNote: true,
                  createdAt: true,
                },
              },
            },
          },
          farms: {
            select: {
              id: true,
              name: true,
              address: true,
              latitude: true,
              longitude: true,
              verificationStatus: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      queue: farmers.map(f => ({
        ...f,
        sandboxCheckSummary: f.farmerProfile?.kycProviderRef
          ? `SANDBOX (${f.farmerProfile.kycProviderRef}) · Manual Admin approval required`
          : 'Not yet submitted',
      })),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  async getSignedDocumentUrl(farmerId: string, docId: string, adminId: string, req?: Request) {
    const doc = await prisma.kycDocument.findUnique({
      where: { id: docId },
      include: { farmerProfile: true },
    });
    if (!doc || doc.farmerProfile.userId !== farmerId) {
      throw new Error('DOCUMENT_NOT_FOUND');
    }

    const storage = getStorageProvider();
    const expiresInSeconds = 300; // 5-minute TTL
    const signedUrl = await storage.getSignedPrivateUrl(doc.storageKey, expiresInSeconds);

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.KYC_DOCUMENT_VIEWED,
      entityType: 'KycDocument',
      entityId: doc.id,
      metadata: { farmerId, docType: doc.docType, expiresInSeconds },
      req,
    });

    return {
      signedUrl,
      expiresInSeconds,
      docType: doc.docType,
      mimeType: doc.mimeType,
    };
  }

  async approveFarmer(farmerId: string, adminId: string, req?: Request) {
    const farmer = await prisma.user.findUnique({
      where: { id: farmerId },
      include: { farmerProfile: true },
    });
    if (!farmer || (farmer.role !== Role.FARMER && farmer.role !== Role.FPO)) {
      throw new Error('FARMER_NOT_FOUND');
    }

    await prisma.$transaction(async tx => {
      await tx.user.update({
        where: { id: farmerId },
        data: { verificationStatus: VerificationStatus.VERIFIED },
      });

      await tx.farm.updateMany({
        where: { ownerId: farmerId },
        data: { verificationStatus: VerificationStatus.VERIFIED },
      });

      if (farmer.farmerProfile) {
        await tx.farmerProfile.update({
          where: { id: farmer.farmerProfile.id },
          data: {
            kycReviewedAt: new Date(),
            kycReviewedById: adminId,
            kycRejectionReason: null,
          },
        });
        await tx.kycDocument.updateMany({
          where: { farmerProfileId: farmer.farmerProfile.id },
          data: { status: KycDocumentStatus.VERIFIED, reviewerNote: 'Approved by Admin' },
        });
      }
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.KYC_APPROVED,
      entityType: 'User',
      entityId: farmerId,
      metadata: { farmerName: farmer.name },
      req,
    });

    await enqueueNotification({
      type: 'KYC_APPROVED',
      recipientId: farmerId,
      message: 'Your Farmer Connect KYC verification has been approved.',
    });

    void analyticsService.trackEvent({
      eventName: 'kyc_approved',
      userId: farmerId,
      role: farmer.role,
      entityType: 'User',
      entityId: farmerId,
      properties: { approvedByAdminId: adminId },
      requestId: req?.id ? String(req.id) : null,
    });

    return { farmerId, verificationStatus: VerificationStatus.VERIFIED };
  }

  async rejectFarmer(farmerId: string, adminId: string, reason: string, req?: Request) {
    const farmer = await prisma.user.findUnique({
      where: { id: farmerId },
      include: { farmerProfile: true },
    });
    if (!farmer || (farmer.role !== Role.FARMER && farmer.role !== Role.FPO)) {
      throw new Error('FARMER_NOT_FOUND');
    }

    await prisma.$transaction(async tx => {
      await tx.user.update({
        where: { id: farmerId },
        data: { verificationStatus: VerificationStatus.REJECTED },
      });

      await tx.farm.updateMany({
        where: { ownerId: farmerId },
        data: { verificationStatus: VerificationStatus.REJECTED },
      });

      if (farmer.farmerProfile) {
        await tx.farmerProfile.update({
          where: { id: farmer.farmerProfile.id },
          data: {
            kycReviewedAt: new Date(),
            kycReviewedById: adminId,
            kycRejectionReason: reason.trim(),
          },
        });
        await tx.kycDocument.updateMany({
          where: { farmerProfileId: farmer.farmerProfile.id },
          data: { status: KycDocumentStatus.REJECTED, reviewerNote: reason.trim() },
        });
      }
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.KYC_REJECTED,
      entityType: 'User',
      entityId: farmerId,
      metadata: { reason: reason.trim() },
      req,
    });

    await enqueueNotification({
      type: 'KYC_REJECTED',
      recipientId: farmerId,
      message: `Your KYC submission was rejected: ${reason.trim()}`,
    });

    return {
      farmerId,
      verificationStatus: VerificationStatus.REJECTED,
      rejectionReason: reason.trim(),
    };
  }
}

export const adminKycService = new AdminKycService();
