import crypto from 'crypto';
import { IMaskedCallProvider, MaskedCallInput, MaskedCallResult } from './maskedCall.interface';

export class MockMaskedCallProvider implements IMaskedCallProvider {
  readonly providerName = 'mock';

  async initiateCall(input: MaskedCallInput): Promise<MaskedCallResult> {
    const hash = crypto
      .createHash('sha256')
      .update(`${input.orderId}:${Date.now()}:${Math.random()}`)
      .digest('hex');
    const suffix = String(parseInt(hash.slice(0, 4), 16) % 9000 + 1000);
    const virtualNumber = `+91-80-4092-${suffix}`;

    return {
      provider: this.providerName,
      providerSessionId: `mock_call_${hash.slice(0, 12)}`,
      virtualNumber,
      expiresAt: new Date(Date.now() + input.maxDurationSeconds * 1000),
      status: 'INITIATED',
    };
  }
}
