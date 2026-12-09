import { ENV } from '../../../config/env';
import {
  BankVerifyInput,
  BankVerifyResult,
  InitiateKycInput,
  InitiateKycResult,
  KycProvider,
  KycStatusResult,
} from './kycProvider.interface';

export class ExternalKycProvider implements KycProvider {
  private assertConfigured() {
    if (!ENV.KYC_API_KEY || !ENV.KYC_API_BASE_URL) {
      throw new Error('KYC_EXTERNAL_CONFIGURATION_MISSING');
    }
  }

  async initiateVerification(input: InitiateKycInput): Promise<InitiateKycResult> {
    this.assertConfigured();
    const resp = await fetch(`${ENV.KYC_API_BASE_URL.replace(/\/$/, '')}/kyc/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.KYC_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) throw new Error('EXTERNAL_KYC_REQUEST_FAILED');
    const json = (await resp.json()) as { referenceId: string; summary?: string; passed?: boolean };
    return {
      providerRef: json.referenceId,
      providerMode: 'EXTERNAL',
      checksPassed: Boolean(json.passed),
      summary: json.summary || 'External KYC verification initiated',
    };
  }

  async verifyBankAccount(input: BankVerifyInput): Promise<BankVerifyResult> {
    this.assertConfigured();
    const resp = await fetch(`${ENV.KYC_API_BASE_URL.replace(/\/$/, '')}/kyc/bank`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.KYC_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) throw new Error('EXTERNAL_BANK_VERIFY_FAILED');
    return (await resp.json()) as BankVerifyResult;
  }

  async getVerificationStatus(providerRef: string): Promise<KycStatusResult> {
    this.assertConfigured();
    const resp = await fetch(
      `${ENV.KYC_API_BASE_URL.replace(/\/$/, '')}/kyc/status/${encodeURIComponent(providerRef)}`,
      {
        headers: { Authorization: `Bearer ${ENV.KYC_API_KEY}` },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!resp.ok) throw new Error('EXTERNAL_KYC_STATUS_FAILED');
    return (await resp.json()) as KycStatusResult;
  }
}
