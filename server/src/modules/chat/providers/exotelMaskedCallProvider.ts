import { ENV } from '../../../config/env';
import { IMaskedCallProvider, MaskedCallInput, MaskedCallResult } from './maskedCall.interface';

export class ExotelMaskedCallProvider implements IMaskedCallProvider {
  readonly providerName = 'exotel';

  async initiateCall(input: MaskedCallInput): Promise<MaskedCallResult> {
    if (!ENV.EXOTEL_SID || !ENV.EXOTEL_API_KEY || !ENV.EXOTEL_API_TOKEN || !ENV.EXOTEL_VIRTUAL_NUMBER) {
      throw new Error('VOICE_PROVIDER_NOT_CONFIGURED: Missing Exotel credentials');
    }

    const endpoint = `https://api.exotel.com/v1/Accounts/${encodeURIComponent(ENV.EXOTEL_SID)}/Calls/connect.json`;
    const auth = Buffer.from(`${ENV.EXOTEL_API_KEY}:${ENV.EXOTEL_API_TOKEN}`).toString('base64');

    const body = new URLSearchParams({
      From: input.callerPhone,
      To: input.calleePhone,
      CallerId: ENV.EXOTEL_VIRTUAL_NUMBER,
      TimeLimit: String(input.maxDurationSeconds),
      Record: 'false',
    });

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });

    const payload = (await resp.json().catch(() => ({}))) as {
      Call?: { Sid?: string; PhoneNumberSid?: string };
    };

    if (!resp.ok || !payload.Call?.Sid) {
      throw new Error(`EXOTEL_CALL_FAILED:${resp.status}`);
    }

    return {
      provider: this.providerName,
      providerSessionId: payload.Call.Sid,
      virtualNumber: ENV.EXOTEL_VIRTUAL_NUMBER,
      expiresAt: new Date(Date.now() + input.maxDurationSeconds * 1000),
      status: 'INITIATED',
    };
  }
}
