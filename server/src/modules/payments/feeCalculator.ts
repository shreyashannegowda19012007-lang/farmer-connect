import { ENV } from '../../config/env';

export interface FeeBreakdown {
  grossAmountPaise: number;
  platformFeePaise: number;
  cgstRateBps: number;
  sgstRateBps: number;
  igstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  gstOnFeePaise: number;
  netFarmerPayoutPaise: number;
  commissionBps: number;
  gstOnCommissionBps: number;
}

export interface BulkPricingResult {
  baseUnitPaise: number;
  discountBps: number;
  discountPerUnitPaise: number;
  effectiveUnitPaise: number;
  effectiveUnitPriceInr: number;
  grossAmountPaise: number;
  savingsPaise: number;
}

/**
 * Resolves the highest qualifying volume discount tier (`[{ minQty, discountBps }]`)
 * in exact integer paise per kg with zero IEEE-754 drift.
 */
export function resolveBulkDiscountPricing(params: {
  baseUnitPriceInr: number;
  quantity: number;
  bulkDiscountTiers?: unknown;
}): BulkPricingResult {
  if (!Number.isFinite(params.baseUnitPriceInr) || params.baseUnitPriceInr <= 0) {
    throw new Error('VALIDATION:baseUnitPriceInr must be positive');
  }
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new Error('VALIDATION:quantity must be positive');
  }

  const baseUnitPaise = Math.round(params.baseUnitPriceInr * 100);
  let bestBps = 0;

  if (Array.isArray(params.bulkDiscountTiers)) {
    for (const tier of params.bulkDiscountTiers) {
      if (!tier || typeof tier !== 'object') continue;
      const minQty = Number((tier as any).minQty);
      const bps = Number((tier as any).discountBps);
      if (
        Number.isFinite(minQty) &&
        minQty > 0 &&
        params.quantity >= minQty &&
        Number.isInteger(bps) &&
        bps > bestBps &&
        bps <= 5000
      ) {
        bestBps = bps;
      }
    }
  }

  const discountPerUnitPaise = bestBps > 0 ? applyBpsHalfUp(baseUnitPaise, bestBps) : 0;
  const effectiveUnitPaise = Math.max(100, baseUnitPaise - discountPerUnitPaise);
  const effectiveUnitPriceInr = effectiveUnitPaise / 100;
  const grossAmountPaise = calculateOrderGrossPaise(effectiveUnitPriceInr, params.quantity);
  const baseGrossPaise = calculateOrderGrossPaise(params.baseUnitPriceInr, params.quantity);
  const savingsPaise = Math.max(0, baseGrossPaise - grossAmountPaise);

  return {
    baseUnitPaise,
    discountBps: bestBps,
    discountPerUnitPaise,
    effectiveUnitPaise,
    effectiveUnitPriceInr,
    grossAmountPaise,
    savingsPaise,
  };
}

/**
 * Converts a finite positive INR price/quantity total into exact integer paise.
 */
export function calculateOrderGrossPaise(agreedPriceInr: number, agreedQuantity: number): number {
  if (!Number.isFinite(agreedPriceInr) || agreedPriceInr <= 0) {
    throw new Error('VALIDATION:agreedPrice must be a positive finite number');
  }
  if (!Number.isFinite(agreedQuantity) || agreedQuantity <= 0) {
    throw new Error('VALIDATION:agreedQuantity must be a positive finite number');
  }
  const grossPaise = Math.round(agreedPriceInr * agreedQuantity * 100);
  if (!Number.isSafeInteger(grossPaise) || grossPaise <= 0) {
    throw new Error('VALIDATION:Order total paise must be a positive safe integer');
  }
  return grossPaise;
}

/**
 * Exact 64-bit BigInt integer multiplication + half-up division by 10,000 bps.
 * Eliminates IEEE-754 floating-point drift on paise splits.
 */
export function applyBpsHalfUp(basePaise: number, bps: number): number {
  if (!Number.isInteger(basePaise) || basePaise < 0) {
    throw new Error(`VALIDATION:basePaise must be a non-negative integer, received ${basePaise}`);
  }
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
    throw new Error(`VALIDATION:bps must be an integer between 0 and 10000, received ${bps}`);
  }
  const result = (BigInt(basePaise) * BigInt(bps) + 5000n) / 10000n;
  return Number(result);
}

/**
 * Splits order grossAmountPaise into platform commission, GST (CGST+SGST intra-state
 * or IGST inter-state), and exact net farmer payout.
 *
 * Invariant: grossAmountPaise === platformFeePaise + gstOnFeePaise + netFarmerPayoutPaise
 */
export function calculateFeeBreakdown(params: {
  grossAmountPaise: number;
  isInterState?: boolean;
  commissionBps?: number;
  gstOnCommissionBps?: number;
}): FeeBreakdown {
  const { grossAmountPaise, isInterState = false } = params;
  if (!Number.isInteger(grossAmountPaise) || grossAmountPaise <= 0) {
    throw new Error('VALIDATION:grossAmountPaise must be a positive integer');
  }

  const commissionBps = Number.isInteger(params.commissionBps)
    ? (params.commissionBps as number)
    : ENV.PLATFORM_COMMISSION_BPS;
  const gstOnCommissionBps = Number.isInteger(params.gstOnCommissionBps)
    ? (params.gstOnCommissionBps as number)
    : ENV.GST_ON_COMMISSION_BPS;

  const platformFeePaise = applyBpsHalfUp(grossAmountPaise, commissionBps);
  const gstOnFeePaise = applyBpsHalfUp(platformFeePaise, gstOnCommissionBps);

  let cgstRateBps = 0;
  let sgstRateBps = 0;
  let igstRateBps = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterState) {
    igstRateBps = gstOnCommissionBps;
    igstPaise = gstOnFeePaise;
  } else {
    // Explicit remainder allocation ensures CGST + SGST equals gstOnFeePaise down to the exact paisa
    cgstRateBps = Math.floor(gstOnCommissionBps / 2);
    sgstRateBps = gstOnCommissionBps - cgstRateBps;
    cgstPaise = Math.floor(gstOnFeePaise / 2);
    sgstPaise = gstOnFeePaise - cgstPaise;
  }

  const netFarmerPayoutPaise = grossAmountPaise - platformFeePaise - gstOnFeePaise;
  if (
    netFarmerPayoutPaise < 0 ||
    platformFeePaise + gstOnFeePaise + netFarmerPayoutPaise !== grossAmountPaise
  ) {
    throw new Error('FEE_INVARIANT_VIOLATION');
  }

  return {
    grossAmountPaise,
    platformFeePaise,
    cgstRateBps,
    sgstRateBps,
    igstRateBps,
    cgstPaise,
    sgstPaise,
    igstPaise,
    gstOnFeePaise,
    netFarmerPayoutPaise,
    commissionBps,
    gstOnCommissionBps,
  };
}

export function calculatePolicyCancellationSplit(
  grossAmountPaise: number,
  policy: 'FREE' | 'LATE_CANCEL' | 'NO_SHOW',
  bpsOverride?: number
): { cancellationFeePaise: number; refundAmountPaise: number } {
  if (!Number.isInteger(grossAmountPaise) || grossAmountPaise <= 0) {
    throw new Error('VALIDATION:grossAmountPaise must be a positive integer');
  }
  if (policy === 'FREE') {
    return { cancellationFeePaise: 0, refundAmountPaise: grossAmountPaise };
  }
  const bps =
    policy === 'LATE_CANCEL'
      ? (bpsOverride ?? ENV.LATE_CANCEL_FEE_BPS)
      : (bpsOverride ?? ENV.NO_SHOW_FEE_BPS);

  // Leave at least 1 paisa refundable when gross >= 2 so Refund CHECK(amountPaise > 0) holds uniformly
  const rawFee = applyBpsHalfUp(grossAmountPaise, bps);
  const cancellationFeePaise = Math.min(rawFee, Math.max(0, grossAmountPaise - 1));
  const refundAmountPaise = grossAmountPaise - cancellationFeePaise;

  if (cancellationFeePaise + refundAmountPaise !== grossAmountPaise) {
    throw new Error('REFUND_SPLIT_INVARIANT_VIOLATION');
  }

  return { cancellationFeePaise, refundAmountPaise };
}
