import { ENV } from '../../../config/env';
import { logger } from '../../../config/logger';

export interface OtpProvider {
  sendOtp(phone: string, code: string, purpose: string): Promise<void>;
}

const lastTestOtps = new Map<string, string>();

export function getLastTestOtp(phone: string): string | undefined {
  if (ENV.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'test') {
    return undefined;
  }
  return lastTestOtps.get(phone);
}

export class MockOtpProvider implements OtpProvider {
  async sendOtp(phone: string, code: string, purpose: string): Promise<void> {
    if (ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
      lastTestOtps.set(phone, code);
      return;
    }
    if (ENV.NODE_ENV !== 'production') {
      logger.info({ phone, purpose, mockOtp: code }, '[MOCK OTP PROVIDER] Generated sandbox verification code');
    }
  }
}

export class Msg91OtpProvider implements OtpProvider {
  async sendOtp(phone: string, code: string, _purpose: string): Promise<void> {
    if (!ENV.MSG91_AUTH_KEY || !ENV.MSG91_TEMPLATE_ID) {
      throw new Error('MSG91_CONFIGURATION_MISSING');
    }

    const mobile = phone.replace(/^\+/, '');
    const resp = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        authkey: ENV.MSG91_AUTH_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: ENV.MSG91_TEMPLATE_ID,
        mobile,
        otp: code,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      logger.error({ status: resp.status }, 'MSG91 OTP API request failed');
      throw new Error('OTP_DELIVERY_FAILED');
    }
  }
}

export function createOtpProvider(): OtpProvider {
  if (ENV.OTP_PROVIDER === 'msg91') {
    return new Msg91OtpProvider();
  }
  return new MockOtpProvider();
}
