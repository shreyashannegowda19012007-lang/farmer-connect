import { v4 as uuidv4 } from 'uuid';
import { logger } from '../../config/logger';

export interface PaymentIntentResponse {
  providerTxId: string;
  status: 'PENDING' | 'AUTHORIZED' | 'FAILED';
  clientSecret?: string;
}

/**
 * MOCK PAYMENT PROVIDER
 * DEVELOPMENT / SIMULATION ONLY - DO NOT PROCESS REAL FUNDS
 */
export class MockPaymentProvider {
  async createPaymentIntent(amount: number, currency: string, idempotencyKey: string): Promise<PaymentIntentResponse> {
    logger.debug({ amount, currency, idempotencyKey }, '[MOCK PROVIDER] Creating simulated payment intent');
    await new Promise(resolve => setTimeout(resolve, 250));

    return {
      providerTxId: `mock_tx_${uuidv4().replace(/-/g, '')}`,
      status: 'PENDING',
      clientSecret: `mock_secret_${uuidv4()}`,
    };
  }
}
