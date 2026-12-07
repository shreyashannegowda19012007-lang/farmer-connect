const MASK_REPLACEMENT = '[contact hidden for privacy]';

export interface SanitizationResult {
  sanitizedText: string;
  originalRedacted: boolean;
  redactedTypes: Array<'EMAIL' | 'PHONE' | 'UPI_HANDLE'>;
}

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// Matches formatted or unformatted phone numbers (e.g. +91 98765-43210, 9876543210, 09876 543210)
const PHONE_CANDIDATE_PATTERN = /(?:\+?\d[\d\s().-]{8,16}\d)/g;

/**
 * Redacts phone numbers and email addresses from order chat messages so buyers,
 * farmers, FPOs, and travellers stay inside Farmer Connect privacy boundaries.
 */
export function redactContactDetails(rawText: string): SanitizationResult {
  let sanitized = rawText;
  const types = new Set<'EMAIL' | 'PHONE' | 'UPI_HANDLE'>();

  sanitized = sanitized.replace(EMAIL_PATTERN, () => {
    types.add('EMAIL');
    return MASK_REPLACEMENT;
  });

  sanitized = sanitized.replace(PHONE_CANDIDATE_PATTERN, match => {
    const digitsOnly = match.replace(/\D/g, '');
    // Ignore dates like 2026-12-07 (8 digits) or short numeric weights/prices
    if (digitsOnly.length >= 10 && digitsOnly.length <= 15) {
      types.add('PHONE');
      return MASK_REPLACEMENT;
    }
    return match;
  });

  return {
    sanitizedText: sanitized,
    originalRedacted: types.size > 0,
    redactedTypes: Array.from(types),
  };
}
