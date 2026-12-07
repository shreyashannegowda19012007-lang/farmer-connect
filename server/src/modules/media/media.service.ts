import crypto from 'crypto';
import sharp from 'sharp';
import { v4 as uuidv4 } from 'uuid';
import { Request } from 'express';
import { AuditAction, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { getStorageProvider } from '../../infra/storage/storageFactory';
import { auditService } from '../audit/audit.service';

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_PRODUCE = 5;

export function detectMimeFromMagicBytes(buffer: Buffer): string | null {
  if (buffer.length >= 8) {
    // PNG
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'image/png';
    }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

export async function canManageProduceAsset(
  produceId: string,
  userId: string,
  role: Role
): Promise<{ ok: boolean; produceExists: boolean }> {
  const produce = await prisma.produce.findUnique({ where: { id: produceId } });
  if (!produce) return { ok: false, produceExists: false };
  if (role === Role.ADMIN || produce.supplierId === userId || produce.managedByFpoId === userId) {
    return { ok: true, produceExists: true };
  }
  if (role === Role.FPO) {
    const membership = await prisma.fpoMembership.findUnique({
      where: { fpoUserId_farmerUserId: { fpoUserId: userId, farmerUserId: produce.supplierId } },
    });
    if (membership && membership.status === 'ACTIVE' && membership.canManageListings) {
      return { ok: true, produceExists: true };
    }
  }
  return { ok: false, produceExists: true };
}

export class MediaService {
  async uploadProducePhoto(
    produceId: string,
    actorId: string,
    actorRole: Role,
    buffer: Buffer,
    isPrimaryRequested: boolean,
    req?: Request
  ) {
    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new Error('FILE_TOO_LARGE');
    }

    const detectedMime = detectMimeFromMagicBytes(buffer);
    if (!detectedMime || !['image/jpeg', 'image/png', 'image/webp'].includes(detectedMime)) {
      throw new Error('UNSUPPORTED_IMAGE_TYPE');
    }

    const authCheck = await canManageProduceAsset(produceId, actorId, actorRole);
    if (!authCheck.produceExists) throw new Error('PRODUCE_NOT_FOUND');
    if (!authCheck.ok) throw new Error('FORBIDDEN');

    const existingPhotos = await prisma.producePhoto.findMany({
      where: { produceId },
      orderBy: { sortOrder: 'asc' },
    });
    if (existingPhotos.length >= MAX_PHOTOS_PER_PRODUCE) {
      throw new Error('MAX_PHOTOS_REACHED');
    }

    const mainImage = await sharp(buffer)
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    const thumbImage = await sharp(buffer)
      .rotate()
      .resize({ width: 320, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();

    const fileId = uuidv4();
    const storage = getStorageProvider();
    const mainKey = `produce/${produceId}/${fileId}.webp`;
    const thumbKey = `produce/${produceId}/${fileId}-thumb.webp`;

    const [mainUpload, thumbUpload] = await Promise.all([
      storage.uploadPublicMedia({ key: mainKey, buffer: mainImage.data, contentType: 'image/webp' }),
      storage.uploadPublicMedia({ key: thumbKey, buffer: thumbImage, contentType: 'image/webp' }),
    ]);

    const makePrimary = isPrimaryRequested || existingPhotos.length === 0;
    const nextSortOrder =
      existingPhotos.length > 0 ? Math.max(...existingPhotos.map(p => p.sortOrder)) + 1 : 0;

    const photo = await prisma.$transaction(async tx => {
      if (makePrimary && existingPhotos.length > 0) {
        await tx.producePhoto.updateMany({
          where: { produceId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      return await tx.producePhoto.create({
        data: {
          produceId,
          storageKey: mainUpload.storageKey,
          publicUrl: mainUpload.publicUrl,
          thumbnailUrl: thumbUpload.publicUrl,
          width: mainImage.info.width ?? null,
          height: mainImage.info.height ?? null,
          sortOrder: nextSortOrder,
          isPrimary: makePrimary,
        },
      });
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.MEDIA_UPLOADED,
      entityType: 'ProducePhoto',
      entityId: photo.id,
      metadata: { produceId, isPrimary: photo.isPrimary },
      req,
    });

    return photo;
  }

  async deleteProducePhoto(produceId: string, photoId: string, actorId: string, actorRole: Role) {
    const authCheck = await canManageProduceAsset(produceId, actorId, actorRole);
    if (!authCheck.produceExists) throw new Error('PRODUCE_NOT_FOUND');
    if (!authCheck.ok) throw new Error('FORBIDDEN');

    const photo = await prisma.producePhoto.findUnique({ where: { id: photoId } });
    if (!photo || photo.produceId !== produceId) {
      throw new Error('PHOTO_NOT_FOUND');
    }

    const storage = getStorageProvider();
    await storage.deleteObject('PUBLIC', photo.storageKey);
    const thumbKey = photo.storageKey.replace(/\.webp$/, '-thumb.webp');
    await storage.deleteObject('PUBLIC', thumbKey);

    await prisma.$transaction(async tx => {
      await tx.producePhoto.delete({ where: { id: photoId } });

      if (photo.isPrimary) {
        const replacement = await tx.producePhoto.findFirst({
          where: { produceId },
          orderBy: { sortOrder: 'asc' },
        });
        if (replacement) {
          await tx.producePhoto.update({
            where: { id: replacement.id },
            data: { isPrimary: true },
          });
        }
      }
    });
  }

  async uploadPrivateKycBuffer(userId: string, docType: string, buffer: Buffer) {
    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new Error('FILE_TOO_LARGE');
    }

    const detectedMime = detectMimeFromMagicBytes(buffer);
    if (!detectedMime || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(detectedMime)) {
      throw new Error('UNSUPPORTED_KYC_FILE_TYPE');
    }

    const extMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    };
    const ext = extMap[detectedMime] || 'bin';
    const checksumSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const storageKey = `kyc/${userId}/${docType.toLowerCase()}-${uuidv4()}.${ext}`;

    const storage = getStorageProvider();
    const uploaded = await storage.uploadPrivateKyc({
      key: storageKey,
      buffer,
      contentType: detectedMime,
    });

    return {
      storageKey: uploaded.storageKey,
      mimeType: detectedMime,
      fileSizeBytes: buffer.length,
      checksumSha256,
    };
  }
}

export const mediaService = new MediaService();
