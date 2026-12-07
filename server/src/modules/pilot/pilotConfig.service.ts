import crypto from 'crypto';
import { Request } from 'express';
import { AuditAction, PilotStage, Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { ensureRedisConnected, getJson, getRedisClient, setJson } from '../../infra/redis';
import { auditService } from '../audit/audit.service';

const CORRIDOR_CACHE_TTL_SEC = 60;
const FLAGS_CACHE_KEY = 'pilot:flags:all';
const DEFAULT_CORRIDOR_CODE = 'BLR_MYS_NH275';

async function invalidatePilotCache(corridorCode?: string) {
  try {
    if (await ensureRedisConnected()) {
      const client = getRedisClient();
      const keys = [FLAGS_CACHE_KEY];
      if (corridorCode) keys.push(`pilot:corridor:${corridorCode}`);
      await client.del(...keys);
    }
  } catch {
    // Non-fatal cache invalidation
  }
}

export class PilotConfigService {
  async getCorridorByCode(code = DEFAULT_CORRIDOR_CODE) {
    const cleanCode = code.trim().toUpperCase();
    const cacheKey = `pilot:corridor:${cleanCode}`;
    const cached = await getJson<any>(cacheKey);
    if (cached) return cached;

    const corridor = await prisma.pilotCorridor.findUnique({ where: { code: cleanCode } });
    if (corridor) {
      await setJson(cacheKey, corridor, CORRIDOR_CACHE_TTL_SEC);
    }
    return corridor;
  }

  async getAllFlagsMap() {
    const cached = await getJson<Record<string, boolean>>(FLAGS_CACHE_KEY);
    if (cached) return cached;

    const rows = await prisma.featureFlag.findMany();
    const map: Record<string, boolean> = {};
    for (const r of rows) {
      map[r.key] = r.enabled;
    }
    await setJson(FLAGS_CACHE_KEY, map, CORRIDOR_CACHE_TTL_SEC);
    return map;
  }

  async isFeatureEnabled(key: string): Promise<boolean> {
    const map = await this.getAllFlagsMap();
    return Boolean(map[key]);
  }

  async getPublicConfig(corridorCode = DEFAULT_CORRIDOR_CODE) {
    const [corridor, flags] = await Promise.all([
      this.getCorridorByCode(corridorCode),
      this.getAllFlagsMap(),
    ]);

    const closedBetaInviteRequired =
      corridor?.stage === PilotStage.CLOSED_BETA || Boolean(flags.closed_beta_invite_required);

    return {
      corridor: corridor
        ? {
            code: corridor.code,
            name: corridor.name,
            stage: corridor.stage,
            isActive: corridor.isActive,
            centerLat: corridor.centerLat,
            centerLng: corridor.centerLng,
            corridorRadiusKm: corridor.corridorRadiusKm,
          }
        : null,
      closedBetaInviteRequired,
      flags,
    };
  }

  async listCorridors() {
    return await prisma.pilotCorridor.findMany({
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateCorridor(
    code: string,
    adminId: string,
    input: {
      stage?: PilotStage;
      corridorRadiusKm?: number;
      payoutSlaHours?: number;
      targetVerifiedFarmers?: number;
      targetMonthlyBookings?: number;
      targetPickupCompletionBps?: number;
      targetPaymentSuccessBps?: number;
      targetPayoutSlaBps?: number;
      targetAppRating?: number;
      isActive?: boolean;
    },
    req?: Request
  ) {
    const cleanCode = code.trim().toUpperCase();
    const existing = await prisma.pilotCorridor.findUnique({ where: { code: cleanCode } });
    if (!existing) throw new Error('CORRIDOR_NOT_FOUND');

    const updateData: Prisma.PilotCorridorUpdateInput = {};
    if (input.stage !== undefined) {
      if (!Object.values(PilotStage).includes(input.stage)) {
        throw new Error('VALIDATION:Invalid PilotStage');
      }
      updateData.stage = input.stage;
    }
    if (input.corridorRadiusKm !== undefined) {
      if (!Number.isFinite(input.corridorRadiusKm) || input.corridorRadiusKm <= 0 || input.corridorRadiusKm > 100) {
        throw new Error('VALIDATION:corridorRadiusKm must be between 0 and 100');
      }
      updateData.corridorRadiusKm = input.corridorRadiusKm;
    }
    if (input.payoutSlaHours !== undefined) {
      if (!Number.isInteger(input.payoutSlaHours) || input.payoutSlaHours < 1 || input.payoutSlaHours > 168) {
        throw new Error('VALIDATION:payoutSlaHours must be an integer between 1 and 168');
      }
      updateData.payoutSlaHours = input.payoutSlaHours;
    }
    if (typeof input.isActive === 'boolean') updateData.isActive = input.isActive;
    if (input.targetVerifiedFarmers !== undefined) updateData.targetVerifiedFarmers = input.targetVerifiedFarmers;
    if (input.targetMonthlyBookings !== undefined) updateData.targetMonthlyBookings = input.targetMonthlyBookings;
    if (input.targetPickupCompletionBps !== undefined) updateData.targetPickupCompletionBps = input.targetPickupCompletionBps;
    if (input.targetPaymentSuccessBps !== undefined) updateData.targetPaymentSuccessBps = input.targetPaymentSuccessBps;
    if (input.targetPayoutSlaBps !== undefined) updateData.targetPayoutSlaBps = input.targetPayoutSlaBps;
    if (input.targetAppRating !== undefined) updateData.targetAppRating = input.targetAppRating;

    const updated = await prisma.pilotCorridor.update({
      where: { code: cleanCode },
      data: updateData,
    });

    await invalidatePilotCache(cleanCode);

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.PILOT_CONFIG_UPDATED,
      entityType: 'PilotCorridor',
      entityId: updated.id,
      metadata: { code: cleanCode, stage: updated.stage, isActive: updated.isActive },
      req,
    });

    return updated;
  }

  async listFlags() {
    return await prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async updateFlag(
    key: string,
    adminId: string,
    input: { enabled?: boolean; rolloutPercent?: number; description?: string },
    req?: Request
  ) {
    const cleanKey = key.trim();
    const existing = await prisma.featureFlag.findUnique({ where: { key: cleanKey } });
    if (!existing) throw new Error('FLAG_NOT_FOUND');

    if (
      input.rolloutPercent !== undefined &&
      (!Number.isInteger(input.rolloutPercent) || input.rolloutPercent < 0 || input.rolloutPercent > 100)
    ) {
      throw new Error('VALIDATION:rolloutPercent must be integer 0..100');
    }

    const updated = await prisma.featureFlag.update({
      where: { key: cleanKey },
      data: {
        ...(typeof input.enabled === 'boolean' ? { enabled: input.enabled } : {}),
        ...(input.rolloutPercent !== undefined ? { rolloutPercent: input.rolloutPercent } : {}),
        ...(input.description ? { description: input.description.trim() } : {}),
        updatedById: adminId,
      },
    });

    await invalidatePilotCache(DEFAULT_CORRIDOR_CODE);

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.PILOT_CONFIG_UPDATED,
      entityType: 'FeatureFlag',
      entityId: updated.id,
      metadata: { key: cleanKey, enabled: updated.enabled, rolloutPercent: updated.rolloutPercent },
      req,
    });

    return updated;
  }

  async listInvites(corridorCode?: string) {
    const where: Prisma.BetaInviteCodeWhereInput = {};
    if (corridorCode) {
      where.corridor = { code: corridorCode.trim().toUpperCase() };
    }
    return await prisma.betaInviteCode.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        corridor: { select: { code: true, name: true } },
      },
    });
  }

  async createInvite(
    adminId: string,
    input: {
      corridorCode?: string;
      code?: string;
      allowedRole?: Role | null;
      maxUses?: number;
      expiresAt?: string | null;
    },
    req?: Request
  ) {
    const corridorCode = (input.corridorCode || DEFAULT_CORRIDOR_CODE).trim().toUpperCase();
    const corridor = await prisma.pilotCorridor.findUnique({ where: { code: corridorCode } });
    if (!corridor) throw new Error('CORRIDOR_NOT_FOUND');

    const maxUses = input.maxUses ?? 10;
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) {
      throw new Error('VALIDATION:maxUses must be an integer between 1 and 10000');
    }

    if (input.allowedRole && !['FARMER', 'FPO', 'BUYER', 'TRAVELLER'].includes(input.allowedRole)) {
      throw new Error('VALIDATION:allowedRole must be FARMER, FPO, BUYER, or TRAVELLER');
    }

    const code = input.code?.trim()
      ? input.code.trim().toUpperCase()
      : `NH275-BETA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new Error('VALIDATION:Invalid expiresAt timestamp');
    }

    const created = await prisma.betaInviteCode.create({
      data: {
        corridorId: corridor.id,
        code,
        allowedRole: input.allowedRole ?? null,
        maxUses,
        expiresAt,
        createdById: adminId,
        isActive: true,
      },
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.BETA_INVITE_CREATED,
      entityType: 'BetaInviteCode',
      entityId: created.id,
      metadata: { code: created.code, corridorCode, allowedRole: created.allowedRole, maxUses },
      req,
    });

    return created;
  }

  async toggleInvite(id: string, adminId: string, isActive: boolean, req?: Request) {
    const existing = await prisma.betaInviteCode.findUnique({ where: { id } });
    if (!existing) throw new Error('INVITE_NOT_FOUND');

    const updated = await prisma.betaInviteCode.update({
      where: { id },
      data: { isActive },
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.PILOT_CONFIG_UPDATED,
      entityType: 'BetaInviteCode',
      entityId: updated.id,
      metadata: { code: updated.code, isActive },
      req,
    });

    return updated;
  }

  /**
   * Checks soft-launch corridor gate & atomically redeems a BetaInviteCode inside caller transaction.
   */
  async enforceAndRedeemInviteInTx(
    tx: Prisma.TransactionClient,
    params: {
      inviteCode?: string | null;
      role: Role;
      corridorCode?: string;
    }
  ): Promise<{ redeemedCode: string | null }> {
    const codeKey = (params.corridorCode || DEFAULT_CORRIDOR_CODE).trim().toUpperCase();
    const [corridor, closedBetaFlag] = await Promise.all([
      tx.pilotCorridor.findUnique({ where: { code: codeKey } }),
      tx.featureFlag.findUnique({ where: { key: 'closed_beta_invite_required' } }),
    ]);

    if (corridor?.stage === PilotStage.PAUSED) {
      throw new Error('PILOT_PAUSED');
    }

    const inviteRequired =
      corridor?.stage === PilotStage.CLOSED_BETA || Boolean(closedBetaFlag?.enabled);
    const suppliedCode = params.inviteCode?.trim() ? params.inviteCode.trim().toUpperCase() : '';

    if (!inviteRequired && !suppliedCode) {
      return { redeemedCode: null };
    }

    if (inviteRequired && !suppliedCode) {
      throw new Error('INVITE_CODE_REQUIRED');
    }

    const lockedRows = await tx.$queryRaw<
      Array<{
        id: string;
        allowedRole: Role | null;
        maxUses: number;
        usedCount: number;
        expiresAt: Date | null;
        isActive: boolean;
      }>
    >`
      SELECT "id", "allowedRole", "maxUses", "usedCount", "expiresAt", "isActive"
      FROM "BetaInviteCode"
      WHERE "code" = ${suppliedCode}
      FOR UPDATE
    `;

    const invite = lockedRows[0];
    if (!invite || !invite.isActive) {
      throw new Error('INVALID_INVITE_CODE');
    }
    if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) {
      throw new Error('INVITE_CODE_EXPIRED');
    }
    if (invite.usedCount >= invite.maxUses) {
      throw new Error('INVITE_CODE_EXHAUSTED');
    }
    if (invite.allowedRole && invite.allowedRole !== params.role) {
      throw new Error('INVITE_ROLE_MISMATCH');
    }

    await tx.betaInviteCode.update({
      where: { id: invite.id },
      data: { usedCount: { increment: 1 } },
    });

    return { redeemedCode: suppliedCode };
  }
}

export const pilotConfigService = new PilotConfigService();
