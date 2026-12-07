import { Request, Response } from 'express';
import { ENV } from '../../config/env';
import { parseTtlToMs } from '../../utils/validation';
import { authService } from './auth.service';
import {
  validateLoginBody,
  validateOtpRequestBody,
  validateOtpVerifyBody,
  validateRegisterBody,
} from './auth.validators';

const REFRESH_COOKIE_NAME = 'refreshToken';

function setRefreshCookie(res: Response, rawToken: string): void {
  const maxAge = parseTtlToMs(ENV.JWT_REFRESH_TTL, 30 * 24 * 60 * 60 * 1000);
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ENV.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ENV.NODE_ENV === 'production',
    path: '/api/auth',
  });
}

function extractRefreshToken(req: Request): string | undefined {
  const fromCookie = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof fromCookie === 'string' && fromCookie.trim()) return fromCookie.trim();
  const fromBody = req.body?.refreshToken;
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody.trim();
  return undefined;
}

export class AuthController {
  async register(req: Request, res: Response) {
    try {
      const parsed = validateRegisterBody((req.body ?? {}) as Record<string, unknown>);
      if ('error' in parsed) {
        return res.status(400).json({ success: false, message: parsed.error });
      }

      const { token, refreshToken, user } = await authService.register(parsed.data, req);
      setRefreshCookie(res, refreshToken);

      return res.status(201).json({
        success: true,
        message: 'User registered successfully',
        data: {
          ...user,
          token,
          refreshToken,
          user,
        },
      });
    } catch (error: any) {
      if (error.message === 'EMAIL_IN_USE' || error.code === 'P2002') {
        return res.status(400).json({ success: false, message: 'Registration failed. Email is already in use.' });
      }
      if (error.message === 'PHONE_IN_USE') {
        return res.status(400).json({ success: false, message: 'Registration failed. Phone number is already in use.' });
      }
      if (
        ['INVITE_CODE_REQUIRED', 'INVALID_INVITE_CODE', 'INVITE_CODE_EXPIRED', 'INVITE_CODE_EXHAUSTED', 'INVITE_ROLE_MISMATCH', 'PILOT_PAUSED'].includes(
          error.message
        )
      ) {
        const msgMap: Record<string, string> = {
          PILOT_PAUSED: 'Pilot onboarding is temporarily paused for maintenance.',
          INVITE_CODE_REQUIRED: 'A valid NH275 closed-beta invite code is required to register right now.',
          INVALID_INVITE_CODE: 'Invalid or deactivated beta invite code.',
          INVITE_CODE_EXPIRED: 'This beta invite code has expired.',
          INVITE_CODE_EXHAUSTED: 'This beta invite code has reached its maximum redemptions.',
          INVITE_ROLE_MISMATCH: 'This beta invite code is restricted to a different account role.',
        };
        return res.status(403).json({
          success: false,
          code: error.message,
          message: msgMap[error.message] || 'Registration restricted by closed-beta gate.',
        });
      }
      req.log?.error({ err: error }, 'Registration error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async login(req: Request, res: Response) {
    try {
      const parsed = validateLoginBody((req.body ?? {}) as Record<string, unknown>);
      if ('error' in parsed) {
        return res.status(400).json({ success: false, message: parsed.error });
      }

      const { token, refreshToken, user } = await authService.login(parsed.data.email, parsed.data.password, req);
      setRefreshCookie(res, refreshToken);

      return res.json({
        success: true,
        message: 'Login successful',
        data: {
          token,
          refreshToken,
          user,
        },
      });
    } catch (error: any) {
      if (error.message === 'INVALID_CREDENTIALS') {
        return res.status(401).json({ success: false, message: 'Invalid credentials' });
      }
      if (error.message === 'ACCOUNT_SUSPENDED') {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your account has been suspended. Please contact support.',
        });
      }
      if (error.message === 'ACCOUNT_DELETED') {
        return res.status(401).json({
          success: false,
          code: 'ACCOUNT_DELETED',
          message: 'This account has been deleted and anonymized.',
        });
      }
      req.log?.error({ err: error }, 'Login error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async requestOtp(req: Request, res: Response) {
    try {
      const parsed = validateOtpRequestBody((req.body ?? {}) as Record<string, unknown>);
      if ('error' in parsed) {
        return res.status(400).json({ success: false, message: parsed.error });
      }

      const data = await authService.requestOtp(parsed.data.phone, parsed.data.purpose, req);
      return res.json({
        success: true,
        message: 'Verification OTP dispatched',
        data,
      });
    } catch (error: any) {
      if (error.message === 'OTP_COOLDOWN') {
        return res.status(429).json({ success: false, message: 'Please wait before requesting another OTP.' });
      }
      if (error.message === 'OTP_RATE_LIMIT') {
        return res.status(429).json({ success: false, message: 'Maximum hourly OTP requests exceeded.' });
      }
      req.log?.error({ err: error }, 'OTP request error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async verifyOtp(req: Request, res: Response) {
    try {
      const parsed = validateOtpVerifyBody((req.body ?? {}) as Record<string, unknown>);
      if ('error' in parsed) {
        return res.status(400).json({ success: false, message: parsed.error });
      }

      const { token, refreshToken, user, isNewUser } = await authService.verifyOtp(parsed.data, req);
      setRefreshCookie(res, refreshToken);

      return res.json({
        success: true,
        message: 'Phone OTP verified successfully',
        data: {
          token,
          refreshToken,
          user,
          isNewUser,
        },
      });
    } catch (error: any) {
      if (error.message === 'OTP_NOT_FOUND' || error.message === 'OTP_INVALID') {
        return res.status(400).json({ success: false, message: 'Invalid OTP code' });
      }
      if (error.message === 'OTP_EXPIRED') {
        return res.status(400).json({ success: false, message: 'OTP code has expired' });
      }
      if (error.message === 'OTP_LOCKED') {
        return res.status(429).json({ success: false, message: 'Too many invalid OTP attempts. Request a new code.' });
      }
      if (error.message === 'ACCOUNT_SUSPENDED') {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your account has been suspended. Please contact support.',
        });
      }
      if (error.message === 'ACCOUNT_DELETED') {
        return res.status(401).json({
          success: false,
          code: 'ACCOUNT_DELETED',
          message: 'This account has been deleted and anonymized.',
        });
      }
      if (
        ['INVITE_CODE_REQUIRED', 'INVALID_INVITE_CODE', 'INVITE_CODE_EXPIRED', 'INVITE_CODE_EXHAUSTED', 'INVITE_ROLE_MISMATCH', 'PILOT_PAUSED'].includes(
          error.message
        )
      ) {
        return res.status(403).json({
          success: false,
          code: error.message,
          message: 'A valid closed-beta invite code is required for new pilot accounts.',
        });
      }
      req.log?.error({ err: error }, 'OTP verify error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async refresh(req: Request, res: Response) {
    try {
      const rawToken = extractRefreshToken(req);
      if (!rawToken) {
        return res.status(401).json({ success: false, message: 'Refresh token required' });
      }

      const { token, refreshToken, user } = await authService.refresh(rawToken, req);
      setRefreshCookie(res, refreshToken);

      return res.json({
        success: true,
        message: 'Token refreshed',
        data: { token, refreshToken, user },
      });
    } catch (error: any) {
      clearRefreshCookie(res);
      if (error.message === 'INVALID_REFRESH_TOKEN' || error.message === 'REFRESH_TOKEN_REUSED') {
        return res.status(401).json({ success: false, message: 'Invalid or revoked refresh token' });
      }
      if (error.message === 'ACCOUNT_SUSPENDED') {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your account has been suspended. Please contact support.',
        });
      }
      if (error.message === 'ACCOUNT_DELETED') {
        return res.status(401).json({
          success: false,
          code: 'ACCOUNT_DELETED',
          message: 'This account has been deleted and anonymized.',
        });
      }
      req.log?.error({ err: error }, 'Token refresh error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async logout(req: Request, res: Response) {
    try {
      const rawToken = extractRefreshToken(req);
      await authService.logout(rawToken, req.user?.id, req);
      clearRefreshCookie(res);
      return res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
      req.log?.error({ err: error }, 'Logout error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async logoutAll(req: Request, res: Response) {
    try {
      const data = await authService.logoutAll(req.user!.id, req);
      clearRefreshCookie(res);
      return res.json({ success: true, message: 'All sessions revoked', data });
    } catch (error) {
      req.log?.error({ err: error }, 'Logout-all error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async me(req: Request, res: Response) {
    try {
      const user = await authService.getMe(req.user!.id);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      return res.json({ success: true, data: { user } });
    } catch (error) {
      req.log?.error({ err: error }, 'Get me error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const authController = new AuthController();
