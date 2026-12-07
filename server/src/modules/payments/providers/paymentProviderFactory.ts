import { ENV } from '../../../config/env';
import { MockPaymentProvider } from './mockPaymentProvider';
import { PaymentMode, PaymentProvider } from './paymentProvider.interface';
import { RazorpayRouteProvider } from './razorpayRouteProvider';

const mockProvider = new MockPaymentProvider();
const razorpayProvider = new RazorpayRouteProvider();

export function getPaymentProvider(): PaymentProvider {
  const configured = (process.env.PAYMENT_PROVIDER || ENV.PAYMENT_PROVIDER || 'mock').toLowerCase();
  if (configured === 'razorpay') {
    return razorpayProvider;
  }
  return mockProvider;
}

export function getPublicPaymentConfig(): {
  provider: 'mock' | 'razorpay';
  mode: PaymentMode;
  isSimulation: boolean;
  razorpayKeyId: string | null;
  commissionBps: number;
  gstOnCommissionBps: number;
  lateCancelFeeBps: number;
  noShowFeeBps: number;
  disclosure: string;
} {
  const active = getPaymentProvider();
  const mode: PaymentMode =
    active.providerName === 'razorpay'
      ? (process.env.RAZORPAY_MODE || ENV.RAZORPAY_MODE || 'test').toLowerCase() === 'live'
        ? 'LIVE'
        : 'TEST_MODE'
      : 'SIMULATED';

  const disclosure =
    mode === 'SIMULATED'
      ? 'SIMULATED PAYMENTS: Development simulation mode active — no real funds are moved.'
      : mode === 'TEST_MODE'
        ? 'RAZORPAY TEST MODE: Connected to Razorpay sandbox (`rzp_test`) — no real bank settlement.'
        : 'LIVE PAYMENTS: Connected to Razorpay Route production gateway.';

  return {
    provider: active.providerName,
    mode,
    isSimulation: mode !== 'LIVE',
    razorpayKeyId: active.providerName === 'razorpay' && ENV.RAZORPAY_KEY_ID ? ENV.RAZORPAY_KEY_ID : null,
    commissionBps: ENV.PLATFORM_COMMISSION_BPS,
    gstOnCommissionBps: ENV.GST_ON_COMMISSION_BPS,
    lateCancelFeeBps: ENV.LATE_CANCEL_FEE_BPS,
    noShowFeeBps: ENV.NO_SHOW_FEE_BPS,
    disclosure,
  };
}
