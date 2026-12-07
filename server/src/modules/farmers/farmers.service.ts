import { Request } from 'express';
import { AuditAction, KycDocumentType, Role, VerificationStatus } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { geoService } from '../geo/geo.service';
import { mediaService } from '../media/media.service';
import { getKycProvider } from './providers/kycFactory';
import { isNonEmptyString, isValidCoordinates } from '../../utils/validation';

const IDENTITY_DOC_TYPES: KycDocumentType[] = [
  KycDocumentType.AADHAAR_FRONT,
  KycDocumentType.AADHAAR_BACK,
  KycDocumentType.PAN_CARD,
  KycDocumentType.SELFIE,
];
const SUPPORTING_DOC_TYPES: KycDocumentType[] = [
  KycDocumentType.BANK_PASSBOOK,
  KycDocumentType.FARM_PROOF,
];

const SUPPORTED_LANGUAGES = ['en', 'hi', 'kn'];

export class FarmersService {
  async getOnboarding(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        phoneVerified: true,
        verificationStatus: true,
        farmerProfile: {
          include: {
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
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            address: true,
            latitude: true,
            longitude: true,
            verificationStatus: true,
            createdAt: true,
          },
        },
      },
    });

    if (!user) throw new Error('USER_NOT_FOUND');

    const docs = user.farmerProfile?.documents || [];
    const hasIdentityDoc = docs.some(d => IDENTITY_DOC_TYPES.includes(d.docType));
    const hasSupportingDoc = docs.some(d => SUPPORTING_DOC_TYPES.includes(d.docType));

    return {
      phoneVerified: user.phoneVerified,
      profileComplete: Boolean(user.farmerProfile),
      farmMapped: user.farms.length > 0,
      kycDocumentsUploaded: hasIdentityDoc && hasSupportingDoc,
      hasIdentityDoc,
      hasSupportingDoc,
      verificationStatus: user.verificationStatus,
      rejectionReason: user.farmerProfile?.kycRejectionReason || null,
      kycProviderMode: 'SANDBOX',
      profile: user.farmerProfile
        ? {
            id: user.farmerProfile.id,
            displayName: user.farmerProfile.displayName,
            preferredLanguage: user.farmerProfile.preferredLanguage,
            village: user.farmerProfile.village,
            district: user.farmerProfile.district,
            state: user.farmerProfile.state,
            pincode: user.farmerProfile.pincode,
            upiId: user.farmerProfile.upiId,
            bankAccountLast4: user.farmerProfile.bankAccountLast4,
            ifscCode: user.farmerProfile.ifscCode,
            kycProviderRef: user.farmerProfile.kycProviderRef,
            kycSubmittedAt: user.farmerProfile.kycSubmittedAt,
            kycReviewedAt: user.farmerProfile.kycReviewedAt,
            kycRejectionReason: user.farmerProfile.kycRejectionReason,
          }
        : null,
      farms: user.farms,
      documents: docs,
    };
  }

  async upsertProfile(
    userId: string,
    body: {
      displayName: string;
      preferredLanguage?: string;
      village: string;
      district: string;
      state: string;
      pincode: string;
      upiId?: string | null;
      bankAccountNumber?: string | null;
      bankAccountLast4?: string | null;
      ifscCode?: string | null;
    }
  ) {
    const lang = body.preferredLanguage ? body.preferredLanguage.trim().toLowerCase() : 'en';
    if (!SUPPORTED_LANGUAGES.includes(lang)) {
      throw new Error('VALIDATION:preferredLanguage must be en, hi, or kn');
    }

    if (!/^\d{6}$/.test(body.pincode.trim())) {
      throw new Error('VALIDATION:pincode must be a 6-digit postal code');
    }

    let last4: string | null = null;
    const rawAccount = body.bankAccountNumber || body.bankAccountLast4;
    if (typeof rawAccount === 'string' && rawAccount.trim()) {
      const digits = rawAccount.replace(/\D/g, '');
      if (digits.length < 4) {
        throw new Error('VALIDATION:bankAccountLast4 must contain at least 4 digits');
      }
      last4 = digits.slice(-4);
    }

    let normalizedIfsc: string | null = null;
    if (typeof body.ifscCode === 'string' && body.ifscCode.trim()) {
      normalizedIfsc = body.ifscCode.trim().toUpperCase();
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalizedIfsc)) {
        throw new Error('VALIDATION:Invalid IFSC code format');
      }
    }

    return await prisma.farmerProfile.upsert({
      where: { userId },
      update: {
        displayName: body.displayName.trim(),
        preferredLanguage: lang,
        village: body.village.trim(),
        district: body.district.trim(),
        state: body.state.trim(),
        pincode: body.pincode.trim(),
        upiId: body.upiId && body.upiId.trim() ? body.upiId.trim() : null,
        ...(last4 ? { bankAccountLast4: last4 } : {}),
        ...(normalizedIfsc !== null ? { ifscCode: normalizedIfsc } : {}),
      },
      create: {
        userId,
        displayName: body.displayName.trim(),
        preferredLanguage: lang,
        village: body.village.trim(),
        district: body.district.trim(),
        state: body.state.trim(),
        pincode: body.pincode.trim(),
        upiId: body.upiId && body.upiId.trim() ? body.upiId.trim() : null,
        bankAccountLast4: last4,
        ifscCode: normalizedIfsc,
      },
    });
  }

  async createFarm(
    userId: string,
    role: Role,
    input: { name: string; address: string; latitude: number; longitude: number },
    req?: Request
  ) {
    if (!isNonEmptyString(input.name) || !isNonEmptyString(input.address)) {
      throw new Error('VALIDATION:Farm name and address are required');
    }
    if (!isValidCoordinates(input.latitude, input.longitude)) {
      throw new Error('VALIDATION:Valid latitude and longitude coordinates are required');
    }

    const farm = await prisma.farm.create({
      data: {
        ownerId: userId,
        name: input.name.trim(),
        address: input.address.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
      },
    });
    await geoService.syncFarmLocationGeo(farm.id, input.latitude, input.longitude);

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.FARM_CREATED,
      entityType: 'Farm',
      entityId: farm.id,
      metadata: { name: farm.name, latitude: farm.latitude, longitude: farm.longitude },
      req,
    });

    return farm;
  }

  async updateFarm(
    userId: string,
    role: Role,
    farmId: string,
    body: Record<string, unknown>,
    req?: Request
  ) {
    const farm = await prisma.farm.findUnique({ where: { id: farmId } });
    if (!farm) throw new Error('FARM_NOT_FOUND');
    if (farm.ownerId !== userId && role !== Role.ADMIN) throw new Error('FORBIDDEN');

    const { name, address, latitude, longitude } = body;
    const updateData: Record<string, unknown> = {};

    if (name !== undefined) {
      if (!isNonEmptyString(name)) throw new Error('VALIDATION:Invalid farm name');
      updateData.name = name.trim();
    }
    if (address !== undefined) {
      if (!isNonEmptyString(address)) throw new Error('VALIDATION:Invalid farm address');
      updateData.address = address.trim();
    }
    if (latitude !== undefined || longitude !== undefined) {
      if (!isValidCoordinates(latitude, longitude)) {
        throw new Error('VALIDATION:Valid latitude and longitude coordinates are required');
      }
      updateData.latitude = latitude;
      updateData.longitude = longitude;
    }

    const updated = await prisma.farm.update({
      where: { id: farmId },
      data: updateData,
    });

    if (latitude !== undefined && longitude !== undefined && isValidCoordinates(latitude, longitude)) {
      await geoService.syncFarmLocationGeo(farmId, latitude as number, longitude as number);
    }

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.FARM_UPDATED,
      entityType: 'Farm',
      entityId: farmId,
      metadata: { updatedFields: Object.keys(updateData) },
      req,
    });

    return updated;
  }

  async uploadKycDocument(
    userId: string,
    role: Role,
    docType: KycDocumentType,
    buffer: Buffer,
    req?: Request
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { farmerProfile: true },
    });
    if (!user) throw new Error('USER_NOT_FOUND');

    let profile = user.farmerProfile;
    if (!profile) {
      profile = await prisma.farmerProfile.create({
        data: {
          userId,
          displayName: user.name,
          preferredLanguage: 'en',
          village: user.location || 'Pending',
          district: user.location || 'Pending',
          state: 'Karnataka',
          pincode: '560001',
        },
      });
    }

    const uploaded = await mediaService.uploadPrivateKycBuffer(userId, docType, buffer);

    const doc = await prisma.kycDocument.create({
      data: {
        farmerProfileId: profile.id,
        docType,
        storageKey: uploaded.storageKey,
        mimeType: uploaded.mimeType,
        fileSizeBytes: uploaded.fileSizeBytes,
        checksumSha256: uploaded.checksumSha256,
        status: 'UPLOADED',
      },
      select: {
        id: true,
        docType: true,
        mimeType: true,
        fileSizeBytes: true,
        status: true,
        createdAt: true,
      },
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.MEDIA_UPLOADED,
      entityType: 'KycDocument',
      entityId: doc.id,
      metadata: { docType, mimeType: doc.mimeType, fileSizeBytes: doc.fileSizeBytes },
      req,
    });

    return doc;
  }

  async submitKyc(userId: string, role: Role, req?: Request) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        farmerProfile: { include: { documents: true } },
        farms: true,
      },
    });
    if (!user) throw new Error('USER_NOT_FOUND');
    if (!user.farmerProfile) throw new Error('PROFILE_INCOMPLETE');
    if (user.farms.length === 0) throw new Error('FARM_REQUIRED');

    const docs = user.farmerProfile.documents;
    const hasIdentityDoc = docs.some(d => IDENTITY_DOC_TYPES.includes(d.docType));
    const hasSupportingDoc = docs.some(d => SUPPORTING_DOC_TYPES.includes(d.docType));
    if (!hasIdentityDoc || !hasSupportingDoc) {
      throw new Error('KYC_DOCUMENTS_REQUIRED');
    }

    const kycProvider = getKycProvider();
    const providerResult = await kycProvider.initiateVerification({
      farmerId: userId,
      displayName: user.farmerProfile.displayName,
      documentCount: docs.length,
      upiId: user.farmerProfile.upiId,
      ifscCode: user.farmerProfile.ifscCode,
    });

    const bankCheck = await kycProvider.verifyBankAccount({
      accountLast4: user.farmerProfile.bankAccountLast4,
      ifscCode: user.farmerProfile.ifscCode,
      upiId: user.farmerProfile.upiId,
    });

    await prisma.$transaction(async tx => {
      await tx.farmerProfile.update({
        where: { id: user.farmerProfile!.id },
        data: {
          kycProviderRef: providerResult.providerRef,
          kycSubmittedAt: new Date(),
          kycRejectionReason: null,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { verificationStatus: VerificationStatus.PENDING },
      });
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.KYC_SUBMITTED,
      entityType: 'FarmerProfile',
      entityId: user.farmerProfile.id,
      metadata: {
        providerMode: providerResult.providerMode,
        providerRef: providerResult.providerRef,
        bankVerified: bankCheck.verified,
      },
      req,
    });

    await enqueueNotification({
      type: 'KYC_SUBMITTED',
      recipientId: userId,
      message: `Farmer KYC submitted (${providerResult.providerMode}) and queued for Admin review.`,
    });

    void analyticsService.trackEvent({
      eventName: 'kyc_submitted',
      userId,
      role,
      entityType: 'FarmerProfile',
      entityId: user.farmerProfile.id,
      properties: { providerMode: providerResult.providerMode },
      requestId: req?.id ? String(req.id) : null,
    });

    return {
      verificationStatus: VerificationStatus.PENDING,
      providerRef: providerResult.providerRef,
      providerMode: providerResult.providerMode,
      summary: providerResult.summary,
      bankCheck,
    };
  }
}

export const farmersService = new FarmersService();
