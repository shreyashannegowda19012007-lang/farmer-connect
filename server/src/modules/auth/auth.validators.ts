import { Role } from '@prisma/client';
import { isNonEmptyString, isValidCoordinates, isValidEmail, normalizePhone } from '../../utils/validation';

export const SELF_REGISTER_ROLES: Role[] = ['FARMER', 'FPO', 'BUYER', 'TRAVELLER'];

export function validateRegisterBody(body: Record<string, unknown>) {
  const { email, password, name, role, location, phone, latitude, longitude, inviteCode, consentVersion } = body;

  if (!isValidEmail(email) || !isNonEmptyString(password) || !isNonEmptyString(name) || typeof role !== 'string') {
    return { error: 'Valid email, password, name, and role are required' };
  }

  if (location !== undefined && location !== null && typeof location !== 'string') {
    return { error: 'Invalid location format' };
  }

  if (password.length < 8 || password.length > 128) {
    return { error: 'Password must be between 8 and 128 characters long' };
  }

  if (!SELF_REGISTER_ROLES.includes(role as Role)) {
    return { error: 'Invalid role' };
  }

  let normalizedPhone: string | null = null;
  if (phone !== undefined && phone !== null && phone !== '') {
    normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return { error: 'Invalid phone number format' };
    }
  }

  if ((latitude !== undefined || longitude !== undefined) && !isValidCoordinates(latitude, longitude)) {
    return { error: 'Invalid latitude/longitude coordinates' };
  }

  return {
    data: {
      email: email.trim().toLowerCase(),
      password,
      name: name.trim(),
      role: role as Role,
      location: typeof location === 'string' && location.trim() ? location.trim() : null,
      phone: normalizedPhone,
      latitude: typeof latitude === 'number' ? latitude : undefined,
      longitude: typeof longitude === 'number' ? longitude : undefined,
      inviteCode: typeof inviteCode === 'string' && inviteCode.trim() ? inviteCode.trim() : undefined,
      consentVersion:
        typeof consentVersion === 'string' && consentVersion.trim() ? consentVersion.trim() : undefined,
    },
  };
}

export function validateLoginBody(body: Record<string, unknown>) {
  const { email, password } = body;
  if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0) {
    return { error: 'Valid email and password are required' };
  }
  return {
    data: {
      email: email.trim().toLowerCase(),
      password,
    },
  };
}

export function validateOtpRequestBody(body: Record<string, unknown>) {
  const { phone, purpose } = body;
  const normalized = normalizePhone(phone);
  if (!normalized) {
    return { error: 'Valid E.164 or 10-digit Indian phone number is required' };
  }
  const resolvedPurpose = purpose === undefined ? 'LOGIN' : purpose;
  if (resolvedPurpose !== 'LOGIN' && resolvedPurpose !== 'VERIFY_PHONE') {
    return { error: 'Invalid OTP purpose' };
  }
  return {
    data: {
      phone: normalized,
      purpose: resolvedPurpose as 'LOGIN' | 'VERIFY_PHONE',
    },
  };
}

export function validateOtpVerifyBody(body: Record<string, unknown>) {
  const { phone, code, name, role, inviteCode, consentVersion } = body;
  const normalized = normalizePhone(phone);
  if (!normalized) {
    return { error: 'Valid phone number is required' };
  }
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) {
    return { error: 'A valid 6-digit OTP code is required' };
  }
  if (role !== undefined && !SELF_REGISTER_ROLES.includes(role as Role)) {
    return { error: 'Invalid role' };
  }
  if (name !== undefined && name !== null && !isNonEmptyString(name)) {
    return { error: 'Name must be a non-empty string' };
  }
  return {
    data: {
      phone: normalized,
      code: code.trim(),
      name: typeof name === 'string' && name.trim() ? name.trim() : undefined,
      role: (role as Role | undefined) ?? 'FARMER',
      inviteCode: typeof inviteCode === 'string' && inviteCode.trim() ? inviteCode.trim() : undefined,
      consentVersion:
        typeof consentVersion === 'string' && consentVersion.trim() ? consentVersion.trim() : undefined,
    },
  };
}
