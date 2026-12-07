import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { Request } from 'express';
import { AuditAction, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { ENV } from '../../config/env';
import { getCooldownTtl, incrementWithWindow, setCooldown } from '../../infra/redis';
import { auditService } from '../audit/audit.service';
import { geoService } from '../geo/geo.service';
import { analyticsService } from '../pilot/analytics.service';
import { pilotConfigService } from '../pilot/pilotConfig.service';
import { createOtpProvider } from './providers/otpProvider';
import { parseTtlToMs } from '../../utils/validation';

const SALT_ROUNDS = 10;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_SEC = 60;
const OTP_HOURLY_MAX = 5;

const otpProvider = createOtpProvider();

function getJwtSecret(): string {
  const secret = ENV.JWT_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET_MISSING');
  }
  return secret;
}

function hashOtpCode(phone: string, code: string): string {
  return crypto.createHmac('sha256', getJwtSecret()).update(`${phone}:${code}`).digest('hex');
}

function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(userId: string): string {
  return jwt.sign({ userId }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: ENV.JWT_ACCESS_TTL as SignOptions['expiresIn'],
  });
}

function formatUserPayload(user: {
  id: string;
  email: string | null;
  phone: string | null;
  phoneVerified: boolean;
  name: string;
  role: Role;
  location: string | null;
  verificationStatus: string;
}) {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    phoneVerified: user.phoneVerified,
    name: user.name,
    role: user.role,
    location: user.location,
    verificationStatus: user.verificationStatus,
  };
}

export class AuthService {
  private async issueRefreshToken(userId: string, req?: Request, familyId?: string) {
    const rawRefreshToken = crypto.randomBytes(64).toString('hex');
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const ttlMs = parseTtlToMs(ENV.JWT_REFRESH_TTL, 30 * 24 * 60 * 60 * 1000);
    const expiresAt = new Date(Date.now() + ttlMs);
    const resolvedFamilyId = familyId || uuidv4();

    const record = await prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        familyId: resolvedFamilyId,
        expiresAt,
        userAgent: req?.get('user-agent') || null,
        ipAddress: req?.ip || null,
      },
    });

    return { rawRefreshToken, record };
  }

  async register(
    input: {
      email: string;
      password: string;
      name: string;
      role: Role;
      location: string | null;
      phone: string | null;
      latitude?: number;
      longitude?: number;
      inviteCode?: string;
      consentVersion?: string;
    },
    req?: Request
  ) {
    const existingByEmail = await prisma.user.findUnique({ where: { email: input.email } });
    if (existingByEmail) {
      throw new Error('EMAIL_IN_USE');
    }

    if (input.phone) {
      const existingByPhone = await prisma.user.findUnique({ where: { phone: input.phone } });
      if (existingByPhone) {
        throw new Error('PHONE_IN_USE');
      }
    }

    const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);
    const { user, redeemedCode } = await prisma.$transaction(async tx => {
      const { redeemedCode: usedCode } = await pilotConfigService.enforceAndRedeemInviteInTx(tx, {
        inviteCode: input.inviteCode,
        role: input.role,
      });

      const createdUser = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          phone: input.phone,
          name: input.name,
          role: input.role,
          location: input.location,
          latitude: input.latitude,
          longitude: input.longitude,
          betaInviteCodeUsed: usedCode,
          consentAcceptedAt: new Date(),
          consentVersion: input.consentVersion || 'dpdp-2026-v1',
        },
      });
      return { user: createdUser, redeemedCode: usedCode };
    });

    if (input.latitude !== undefined && input.longitude !== undefined) {
      await geoService.syncUserLocationGeo(user.id, input.latitude, input.longitude);
    }

    const token = signAccessToken(user.id);
    const { rawRefreshToken } = await this.issueRefreshToken(user.id, req);

    await auditService.record({
      actorId: user.id,
      actorRole: user.role,
      action: AuditAction.USER_REGISTERED,
      entityType: 'User',
      entityId: user.id,
      metadata: { method: 'EMAIL', role: user.role, betaInviteCodeUsed: redeemedCode },
      req,
    });

    if (redeemedCode) {
      await auditService.record({
        actorId: user.id,
        actorRole: user.role,
        action: AuditAction.BETA_INVITE_REDEEMED,
        entityType: 'BetaInviteCode',
        metadata: { code: redeemedCode, role: user.role },
        req,
      });
    }

    await analyticsService.trackEvent({
      eventName: 'signup_completed',
      userId: user.id,
      role: user.role,
      entityType: 'User',
      entityId: user.id,
      properties: { method: 'EMAIL', redeemedCode: redeemedCode || null },
      requestId: (req as any)?.requestId,
    });

    return { token, refreshToken: rawRefreshToken, user: formatUserPayload(user) };
  }

  async login(email: string, password: string, req?: Request) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      await auditService.record({
        action: AuditAction.USER_LOGIN_FAILED,
        entityType: 'User',
        metadata: { email, reason: 'USER_NOT_FOUND_OR_NO_PASSWORD' },
        req,
      });
      throw new Error('INVALID_CREDENTIALS');
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      await auditService.record({
        actorId: user.id,
        actorRole: user.role,
        action: AuditAction.USER_LOGIN_FAILED,
        entityType: 'User',
        entityId: user.id,
        metadata: { email, reason: 'WRONG_PASSWORD' },
        req,
      });
      throw new Error('INVALID_CREDENTIALS');
    }

    if (user.deletedAt || user.anonymizedAt) {
      throw new Error('ACCOUNT_DELETED');
    }

    if (user.isSuspended) {
      await auditService.record({
        actorId: user.id,
        actorRole: user.role,
        action: AuditAction.USER_LOGIN_FAILED,
        entityType: 'User',
        entityId: user.id,
        metadata: { email, reason: 'ACCOUNT_SUSPENDED' },
        req,
      });
      throw new Error('ACCOUNT_SUSPENDED');
    }

    const token = signAccessToken(user.id);
    const { rawRefreshToken } = await this.issueRefreshToken(user.id, req);

    await auditService.record({
      actorId: user.id,
      actorRole: user.role,
      action: AuditAction.USER_LOGIN_SUCCESS,
      entityType: 'User',
      entityId: user.id,
      metadata: { method: 'EMAIL' },
      req,
    });

    return { token, refreshToken: rawRefreshToken, user: formatUserPayload(user) };
  }

  async requestOtp(phone: string, purpose: 'LOGIN' | 'VERIFY_PHONE', req?: Request) {
    const cooldownKey = `otp:cooldown:${phone}`;
    const cooldownTtl = await getCooldownTtl(cooldownKey);
    if (cooldownTtl > 0) {
      throw new Error('OTP_COOLDOWN');
    }

    const hourlyKey = `otp:hourly:${phone}`;
    const count = await incrementWithWindow(hourlyKey, 3600);
    if (count > OTP_HOURLY_MAX) {
      throw new Error('OTP_RATE_LIMIT');
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = hashOtpCode(phone, code);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    const otpRecord = await prisma.otpCode.create({
      data: {
        phone,
        codeHash,
        purpose,
        expiresAt,
      },
    });

    await setCooldown(cooldownKey, OTP_COOLDOWN_SEC);
    await otpProvider.sendOtp(phone, code, purpose);

    await auditService.record({
      actorId: req?.user?.id || null,
      actorRole: req?.user?.role || null,
      action: AuditAction.OTP_REQUESTED,
      entityType: 'OtpCode',
      entityId: otpRecord.id,
      metadata: { phone, purpose },
      req,
    });

    return {
      phone,
      expiresInSeconds: OTP_TTL_MS / 1000,
      provider: ENV.OTP_PROVIDER,
    };
  }

  async verifyOtp(
    input: { phone: string; code: string; name?: string; role: Role; inviteCode?: string; consentVersion?: string },
    req?: Request
  ) {
    const latestOtp = await prisma.otpCode.findFirst({
      where: { phone: input.phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestOtp) {
      throw new Error('OTP_NOT_FOUND');
    }

    if (latestOtp.expiresAt.getTime() <= Date.now()) {
      throw new Error('OTP_EXPIRED');
    }

    if (latestOtp.attempts >= latestOtp.maxAttempts) {
      throw new Error('OTP_LOCKED');
    }

    const expectedHash = Buffer.from(latestOtp.codeHash, 'hex');
    const actualHash = Buffer.from(hashOtpCode(input.phone, input.code), 'hex');
    const matched = expectedHash.length === actualHash.length && crypto.timingSafeEqual(expectedHash, actualHash);

    if (!matched) {
      const updated = await prisma.otpCode.update({
        where: { id: latestOtp.id },
        data: { attempts: { increment: 1 } },
      });
      if (updated.attempts >= updated.maxAttempts) {
        throw new Error('OTP_LOCKED');
      }
      throw new Error('OTP_INVALID');
    }

    const result = await prisma.$transaction(async tx => {
      await tx.otpCode.update({
        where: { id: latestOtp.id },
        data: { consumedAt: new Date() },
      });

      let user = await tx.user.findUnique({ where: { phone: input.phone } });
      let isNewUser = false;
      let redeemedCode: string | null = null;

      if (user) {
        if (user.deletedAt || user.anonymizedAt) {
          throw new Error('ACCOUNT_DELETED');
        }
        if (user.isSuspended) {
          throw new Error('ACCOUNT_SUSPENDED');
        }
      }

      if (!user) {
        isNewUser = true;
        const inviteOutcome = await pilotConfigService.enforceAndRedeemInviteInTx(tx, {
          inviteCode: input.inviteCode,
          role: input.role,
        });
        redeemedCode = inviteOutcome.redeemedCode;
        user = await tx.user.create({
          data: {
            phone: input.phone,
            phoneVerified: true,
            name: input.name || `User ${input.phone.slice(-4)}`,
            role: input.role,
            betaInviteCodeUsed: redeemedCode,
            consentAcceptedAt: new Date(),
            consentVersion: input.consentVersion || 'dpdp-2026-v1',
          },
        });
      } else if (!user.phoneVerified) {
        user = await tx.user.update({
          where: { id: user.id },
          data: { phoneVerified: true },
        });
      }

      return { user, isNewUser, redeemedCode };
    });

    const token = signAccessToken(result.user.id);
    const { rawRefreshToken } = await this.issueRefreshToken(result.user.id, req);

    await auditService.record({
      actorId: result.user.id,
      actorRole: result.user.role,
      action: AuditAction.OTP_VERIFIED,
      entityType: 'User',
      entityId: result.user.id,
      metadata: { phone: input.phone, isNewUser: result.isNewUser },
      req,
    });

    if (result.isNewUser && result.redeemedCode) {
      await auditService.record({
        actorId: result.user.id,
        actorRole: result.user.role,
        action: AuditAction.BETA_INVITE_REDEEMED,
        entityType: 'BetaInviteCode',
        metadata: { code: result.redeemedCode, role: result.user.role },
        req,
      });
    }
    if (result.isNewUser) {
      await analyticsService.trackEvent({
        eventName: 'signup_completed',
        userId: result.user.id,
        role: result.user.role,
        entityType: 'User',
        entityId: result.user.id,
        properties: { method: 'PHONE_OTP', redeemedCode: result.redeemedCode || null },
        requestId: (req as any)?.requestId,
      });
    }

    return {
      token,
      refreshToken: rawRefreshToken,
      user: formatUserPayload(result.user),
      isNewUser: result.isNewUser,
    };
  }

  async refresh(rawRefreshToken: string, req?: Request) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing || existing.expiresAt.getTime() <= Date.now()) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    // Reuse detection: if an already-revoked token is replayed, revoke the entire token family
    if (existing.revokedAt !== null) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await auditService.record({
        actorId: existing.userId,
        actorRole: existing.user.role,
        action: AuditAction.TOKEN_REVOKED,
        entityType: 'RefreshToken',
        entityId: existing.id,
        metadata: { reason: 'REFRESH_TOKEN_REUSE_DETECTED', familyId: existing.familyId },
        req,
      });

      throw new Error('REFRESH_TOKEN_REUSED');
    }

    if (existing.user.deletedAt || existing.user.anonymizedAt) {
      throw new Error('ACCOUNT_DELETED');
    }

    if (existing.user.isSuspended) {
      throw new Error('ACCOUNT_SUSPENDED');
    }

    const newRawRefreshToken = crypto.randomBytes(64).toString('hex');
    const newTokenHash = hashRefreshToken(newRawRefreshToken);
    const ttlMs = parseTtlToMs(ENV.JWT_REFRESH_TTL, 30 * 24 * 60 * 60 * 1000);
    const expiresAt = new Date(Date.now() + ttlMs);

    await prisma.$transaction(async tx => {
      const replacement = await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: newTokenHash,
          familyId: existing.familyId,
          expiresAt,
          userAgent: req?.get('user-agent') || null,
          ipAddress: req?.ip || null,
        },
      });

      await tx.refreshToken.update({
        where: { id: existing.id },
        data: {
          revokedAt: new Date(),
          replacedByTokenId: replacement.id,
        },
      });
    });

    const token = signAccessToken(existing.userId);

    await auditService.record({
      actorId: existing.userId,
      actorRole: existing.user.role,
      action: AuditAction.TOKEN_REFRESHED,
      entityType: 'RefreshToken',
      entityId: existing.id,
      metadata: { familyId: existing.familyId },
      req,
    });

    return {
      token,
      refreshToken: newRawRefreshToken,
      user: formatUserPayload(existing.user),
    };
  }

  async logout(rawRefreshToken: string | undefined, userId?: string, req?: Request) {
    if (rawRefreshToken) {
      const tokenHash = hashRefreshToken(rawRefreshToken);
      const tokenRecord = await prisma.refreshToken.findUnique({ where: { tokenHash } });
      if (tokenRecord && !tokenRecord.revokedAt) {
        await prisma.refreshToken.update({
          where: { id: tokenRecord.id },
          data: { revokedAt: new Date() },
        });
        await auditService.record({
          actorId: tokenRecord.userId,
          actorRole: req?.user?.role || null,
          action: AuditAction.TOKEN_REVOKED,
          entityType: 'RefreshToken',
          entityId: tokenRecord.id,
          metadata: { reason: 'LOGOUT' },
          req,
        });
      }
    } else if (userId) {
      await auditService.record({
        actorId: userId,
        actorRole: req?.user?.role || null,
        action: AuditAction.TOKEN_REVOKED,
        entityType: 'User',
        entityId: userId,
        metadata: { reason: 'LOGOUT_WITHOUT_COOKIE' },
        req,
      });
    }
  }

  async logoutAll(userId: string, req?: Request) {
    const result = await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await auditService.record({
      actorId: userId,
      actorRole: req?.user?.role || null,
      action: AuditAction.TOKEN_REVOKED,
      entityType: 'User',
      entityId: userId,
      metadata: { reason: 'LOGOUT_ALL', revokedCount: result.count },
      req,
    });

    return { revokedCount: result.count };
  }

  async getMe(userId: string) {
    return await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        phoneVerified: true,
        name: true,
        role: true,
        location: true,
        latitude: true,
        longitude: true,
        verificationStatus: true,
        createdAt: true,
      },
    });
  }
}

export const authService = new AuthService();
