import { ENV } from '../../../config/env';
import { ExternalKycProvider } from './externalKycProvider';
import { KycProvider } from './kycProvider.interface';
import { SandboxKycProvider } from './sandboxKycProvider';

let kycProvider: KycProvider | null = null;

export function getKycProvider(): KycProvider {
  if (!kycProvider) {
    kycProvider =
      ENV.KYC_PROVIDER === 'external' ? new ExternalKycProvider() : new SandboxKycProvider();
  }
  return kycProvider;
}
