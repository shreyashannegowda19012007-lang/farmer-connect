import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';
import {
  CapturePaymentInput,
  CreateOrderIntentInput,
  CreateRouteTransferInput,
  InitiateRefundInput,
  OrderIntentResult,
  PaymentMode,
  PaymentProvider,
  ProviderRefundResult,
  RouteTransferResult,
  VerifyCheckoutSignatureInput,
} from './paymentProvider.interface';

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Deterministic Offline / CI Mock Payment & Route Provider.
 * Enforces real HMAC-SHA256 signature verification so webhook and checkout
 * security checks execute authentically even in offline environments.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly providerName = 'mock' as const;
  readonly mode: PaymentMode = 'SIMULATED';

  async createOrderIntent(input: CreateOrderIntentInput): Promise<OrderIntentResult> {
    logger.debug(
      { orderId: input.orderId, amountPaise: input.amountPaise, currency: input.currency },
      '[MOCK PROVIDER] Creating simulated order intent'
    );
    const shortId = uuidv4().replace(/-/g, '').slice(0, 18);
    return {
      provider: 'mock',
      providerOrderId: `order_mock_${shortId}`,
      providerTxId: `pay_mock_init_${shortId}`,
      status: 'PENDING',
      clientSecret: `mock_secret_${shortId}`,
    };
  }

  verifyCheckoutSignature(input: VerifyCheckoutSignatureInput): boolean {
    const secret = ENV.RAZORPAY_WEBHOOK_SECRET || 'dev-razorpay-webhook-secret-local';
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${input.providerOrderId}|${input.providerPaymentId}`)
      .digest('hex');
    return timingSafeEqualHex(expected, input.signature.trim());
  }

  async capturePayment(_input: CapturePaymentInput): Promise<{ status: 'CAPTURED' }> {
    return { status: 'CAPTURED' };
  }

  async createRouteTransfer(input: CreateRouteTransferInput): Promise<RouteTransferResult> {
    const transferSuffix = crypto
      .createHash('sha256')
      .update(input.idempotencyKey)
      .digest('hex')
      .slice(0, 14);
    return {
      providerTransferId: `trf_mock_${transferSuffix}`,
      status: input.onHold ? 'ON_HOLD' : 'TRANSFERRED',
    };
  }

  async releaseRouteTransfer(_input: { providerTransferId: string }): Promise<{ status: 'TRANSFERRED' }> {
    return { status: 'TRANSFERRED' };
  }

  async initiateRefund(input: InitiateRefundInput): Promise<ProviderRefundResult> {
    const refundSuffix = crypto
      .createHash('sha256')
      .update(input.idempotencyKey)
      .digest('hex')
      .slice(0, 14);
    return {
      providerRefundId: `rfnd_mock_${refundSuffix}`,
      status: 'PROCESSED',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!signatureHeader || !rawBody || rawBody.length === 0) return false;
    const secret = ENV.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return timingSafeEqualHex(expected, signatureHeader.trim());
  }
}
