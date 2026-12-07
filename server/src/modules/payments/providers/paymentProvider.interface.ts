export type PaymentMode = 'SIMULATED' | 'TEST_MODE' | 'LIVE';

export interface CreateOrderIntentInput {
  orderId: string;
  amountPaise: number;
  currency: string;
  idempotencyKey: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface OrderIntentResult {
  provider: 'mock' | 'razorpay';
  providerOrderId: string;
  providerTxId: string;
  status: 'PENDING' | 'AUTHORIZED' | 'FAILED';
  clientSecret?: string;
}

export interface VerifyCheckoutSignatureInput {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}

export interface CapturePaymentInput {
  providerPaymentId: string;
  amountPaise: number;
  currency?: string;
}

export interface CreateRouteTransferInput {
  providerPaymentId: string;
  linkedAccountId: string;
  amountPaise: number;
  currency: string;
  onHold: boolean;
  notes?: Record<string, string>;
  idempotencyKey: string;
}

export interface RouteTransferResult {
  providerTransferId: string;
  status: 'SCHEDULED' | 'PROCESSING' | 'TRANSFERRED' | 'ON_HOLD';
}

export interface InitiateRefundInput {
  providerPaymentId: string;
  amountPaise: number;
  reverseAllTransfers?: boolean;
  notes?: Record<string, string>;
  idempotencyKey: string;
}

export interface ProviderRefundResult {
  providerRefundId: string;
  status: 'PROCESSING' | 'PROCESSED';
}

export interface PaymentProvider {
  readonly providerName: 'mock' | 'razorpay';
  readonly mode: PaymentMode;

  createOrderIntent(input: CreateOrderIntentInput): Promise<OrderIntentResult>;
  verifyCheckoutSignature(input: VerifyCheckoutSignatureInput): boolean;
  capturePayment(input: CapturePaymentInput): Promise<{ status: 'CAPTURED' }>;
  createRouteTransfer(input: CreateRouteTransferInput): Promise<RouteTransferResult>;
  releaseRouteTransfer(input: { providerTransferId: string }): Promise<{ status: 'TRANSFERRED' }>;
  initiateRefund(input: InitiateRefundInput): Promise<ProviderRefundResult>;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
}
