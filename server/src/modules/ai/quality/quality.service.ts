import { v4 as uuidv4 } from 'uuid';
import { Request } from 'express';
import { AuditAction, Role } from '@prisma/client';
import { prisma } from '../../../infra/prisma';
import { getStorageProvider } from '../../../infra/storage/storageFactory';
import { auditService } from '../../audit/audit.service';
import { detectMimeFromMagicBytes, MAX_FILE_SIZE_BYTES } from '../../media/media.service';
import { getVisionQualityProvider } from './quality.providers';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export class QualityService {
  async assessProduceImage(
    actorId: string,
    actorRole: Role,
    input: {
      buffer: Buffer;
      originalName?: string;
      cropHint?: string;
      produceId?: string;
    },
    req?: Request
  ) {
    if (!input.buffer || input.buffer.length === 0) {
      throw new Error('VALIDATION:Image file is required');
    }
    if (input.buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new Error('VALIDATION:Image file exceeds maximum 5 MB size');
    }

    const detectedMime = detectMimeFromMagicBytes(input.buffer);
    if (!detectedMime || !MIME_EXT[detectedMime]) {
      throw new Error('VALIDATION:Only valid JPEG, PNG, or WebP image files are accepted');
    }

    if (input.produceId) {
      const produce = await prisma.produce.findUnique({ where: { id: input.produceId } });
      if (!produce) throw new Error('PRODUCE_NOT_FOUND');
      if (actorRole !== Role.ADMIN && produce.supplierId !== actorId) {
        throw new Error('FORBIDDEN');
      }
    }

    const storage = getStorageProvider();
    const key = `quality/${actorId}/${uuidv4()}.${MIME_EXT[detectedMime]}`;
    const stored = await storage.uploadPublicMedia({
      key,
      buffer: input.buffer,
      contentType: detectedMime,
    });

    const provider = getVisionQualityProvider();
    const analysis = await provider.analyzeImage({
      buffer: input.buffer,
      mimeType: detectedMime,
      cropHint: input.cropHint,
      filename: input.originalName,
    });

    const assessment = await prisma.qualityAssessment.create({
      data: {
        userId: actorId,
        produceId: input.produceId || null,
        imageStorageKey: stored.storageKey,
        imageUrl: stored.publicUrl || null,
        cropHint: input.cropHint?.trim() || null,
        predictedCrop: analysis.predictedCrop,
        predictedGrade: analysis.predictedGrade,
        freshnessScore: analysis.freshnessScore,
        defectTags: analysis.defectTags,
        confidenceScore: analysis.confidenceScore,
        source: analysis.source,
        mode: analysis.mode,
        provider: analysis.provider,
        modelVersion: analysis.modelVersion,
        latencyMs: analysis.latencyMs,
      },
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.QUALITY_ASSESSMENT_RUN,
      entityType: 'QualityAssessment',
      entityId: assessment.id,
      metadata: {
        predictedCrop: assessment.predictedCrop,
        predictedGrade: assessment.predictedGrade,
        freshnessScore: assessment.freshnessScore,
        mode: assessment.mode,
        provider: assessment.provider,
        fallbackUsed: analysis.fallbackUsed,
      },
      req,
    });

    return {
      assessment,
      fallbackUsed: analysis.fallbackUsed,
      disclosure:
        analysis.mode === 'LIVE_AI'
          ? `Live AI Vision (${analysis.provider} / ${analysis.modelVersion})`
          : 'Image Heuristic Fallback (Pixel luminance, color chroma & variance via Sharp — not a hosted ML Vision model)',
    };
  }

  async getHistory(userId: string) {
    return await prisma.qualityAssessment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async recordGroundTruth(
    assessmentId: string,
    groundTruthGrade: string,
    actorId: string,
    actorRole: Role,
    req?: Request
  ) {
    const clean = groundTruthGrade.trim().toUpperCase();
    if (!['A', 'B', 'C'].includes(clean)) {
      throw new Error('VALIDATION:groundTruthGrade must be A, B, or C');
    }
    const existing = await prisma.qualityAssessment.findUnique({ where: { id: assessmentId } });
    if (!existing) throw new Error('ASSESSMENT_NOT_FOUND');

    const updated = await prisma.qualityAssessment.update({
      where: { id: assessmentId },
      data: { groundTruthGrade: clean },
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.QUALITY_ASSESSMENT_RUN,
      entityType: 'QualityAssessment',
      entityId: assessmentId,
      metadata: { groundTruthGrade: clean, predictedGrade: existing.predictedGrade },
      req,
    });

    return updated;
  }
}

export const qualityService = new QualityService();
