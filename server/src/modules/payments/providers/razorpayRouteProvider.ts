import crypto from 'crypto';
import { ENV } from '../../../config/env';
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
import { timingSafeEqualHex } from './mockPaymentProvider';

/**
 * Razorpay Route REST API adapter supporting Test Mode (rzp_test_*) and Live Mode.
 */
export class RazorpayRouteProvider implements PaymentProvider {
  readonly providerName = 'razorpay' as const;
  private readonly baseUrl = 'https://api.razorpay.com/v1';

  get mode(): PaymentMode {
    return ENV.RAZORPAY_MODE === 'live' ? 'LIVE' : 'TEST_MODE';
  }

  private getAuthHeader(): string {
    if (!ENV.RAZORPAY_KEY_ID || !ENV.RAZORPAY_KEY_SECRET) {
      throw new Error('RAZORPAY_CREDENTIALS_MISSING');
    }
    const token = Buffer.from(`${ENV.RAZORPAY_KEY_ID}:${ENV.RAZORPAY_KEY_SECRET}`).toString('base64');
    return `Basic ${token}`;
  }

  private async requestJson<T>(
    method: 'POST' | 'PATCH' | 'GET',
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: this.getAuthHeader(),
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'X-Razorpay-Idempotency-Key': idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        const msg = data?.error?.description || `Razorpay API HTTP ${res.status}`;
        throw new Error(`RAZORPAY_API_ERROR:${msg}`);
      }
      return data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async createOrderIntent(input: CreateOrderIntentInput): Promise<OrderIntentResult> {
    const order = await this.requestJson<{ id: string }>(
      'POST',
      '/orders',
      {
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt.slice(0, 40),
        notes: input.notes ?? {},
      },
      input.idempotencyKey
    );

    return {
      provider: 'razorpay',
      providerOrderId: order.id,
      providerTxId: order.id,
      status: 'PENDING',
    };
  }

  verifyCheckoutSignature(input: VerifyCheckoutSignatureInput): boolean {
    if (!ENV.RAZORPAY_KEY_SECRET) return false;
    const expected = crypto
      .createHmac('sha256', ENV.RAZORPAY_KEY_SECRET)
      .update(`${input.providerOrderId}|${input.providerPaymentId}`)
      .digest('hex');
    return timingSafeEqualHex(expected, input.signature.trim());
  }

  async capturePayment(input: CapturePaymentInput): Promise<{ status: 'CAPTURED' }> {
    await this.requestJson('POST', `/payments/${encodeURIComponent(input.providerPaymentId)}/capture`, {
      amount: input.amountPaise,
      currency: input.currency || 'INR',
    });
    return { status: 'CAPTURED' };
  }

  async createRouteTransfer(input: CreateRouteTransferInput): Promise<RouteTransferResult> {
    const res = await this.requestJson<{ items?: Array<{ id: string }> }>(
      'POST',
      `/payments/${encodeURIComponent(input.providerPaymentId)}/transfers`,
      {
        transfers: [
          {
            account: input.linkedAccountId,
            amount: input.amountPaise,
            currency: input.currency,
            on_hold: input.onHold ? 1 : 0,
            notes: input.notes ?? {},
          },
        ],
      },
      input.idempotencyKey
    );

    const trfId = res.items?.[0]?.id;
    if (!trfId) {
      throw new Error('RAZORPAY_TRANSFER_ID_MISSING');
    }

    return {
      providerTransferId: trfId,
      status: input.onHold ? 'ON_HOLD' : 'TRANSFERRED',
    };
  }

  async releaseRouteTransfer(input: { providerTransferId: string }): Promise<{ status: 'TRANSFERRED' }> {
    await this.requestJson('PATCH', `/transfers/${encodeURIComponent(input.providerTransferId)}`, {
      on_hold: 0,
    });
    return { status: 'TRANSFERRED' };
  }

  async initiateRefund(input: InitiateRefundInput): Promise<ProviderRefundResult> {
    const rfnd = await this.requestJson<{ id: string; status?: string }>(
      'POST',
      `/payments/${encodeURIComponent(input.providerPaymentId)}/refund`,
      {
        amount: input.amountPaise,
        reverse_all: input.reverseAllTransfers ? 1 : 0,
        notes: input.notes ?? {},
      },
      input.idempotencyKey
    );

    return {
      providerRefundId: rfnd.id,
      status: rfnd.status === 'processed' ? 'PROCESSED' : 'PROCESSING',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!signatureHeader || !rawBody || rawBody.length === 0) return false;
    if (!ENV.RAZORPAY_WEBHOOK_SECRET) return false;
    const expected = crypto.createHmac('sha256', ENV.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
    return timingSafeEqualHex(expected, signatureHeader.trim());
  }
}
