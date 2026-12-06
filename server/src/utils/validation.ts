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
