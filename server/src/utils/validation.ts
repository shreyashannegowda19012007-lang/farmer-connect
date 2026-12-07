export function isValidUUID(uuid: unknown): uuid is string {
  if (!uuid || typeof uuid !== 'string') return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isValidEmail(value: unknown): value is string {
  if (!isNonEmptyString(value)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function normalizePhone(value: unknown): string | null {
  if (!isNonEmptyString(value)) return null;
  const cleaned = value.trim().replace(/[\s\-()]/g, '');
  // Support 10-digit Indian mobile numbers (starting 6-9) -> +91XXXXXXXXXX
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  // Support E.164 format (+ followed by 10 to 15 digits)
  if (/^\+[1-9]\d{9,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function isValidCoordinates(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function normalizeCrop(crop: string): string {
  return crop.trim().toLowerCase();
}

export function normalizeGrade(grade: string): string {
  return grade.trim().toLowerCase().replace(/^grade\s+/i, '');
}

export function roundQuantity(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded <= 1e-6 ? 0 : rounded;
}

export function parseTtlToMs(ttl: string, fallbackMs: number): number {
  const match = ttl.trim().match(/^(\d+)([smhd])$/i);
  if (!match) return fallbackMs;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * (multipliers[unit] || 1000);
}
