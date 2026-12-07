import { v4 as uuidv4 } from 'uuid';
import {
  BankVerifyInput,
  BankVerifyResult,
  InitiateKycInput,
  InitiateKycResult,
  KycProvider,
  KycStatusResult,
} from './kycProvider.interface';

export class SandboxKycProvider implements KycProvider {
  async initiateVerification(input: InitiateKycInput): Promise<InitiateKycResult> {
    const forceReject = input.displayName.toUpperCase().includes('TEST_REJECT');
    const providerRef = `SANDBOX-KYC-${uuidv4().slice(0, 8).toUpperCase()}`;

    return {
      providerRef,
      providerMode: 'SANDBOX',
      checksPassed: !forceReject && input.documentCount >= 2,
      summary: forceReject
        ? 'SANDBOX simulation flagged identity mismatch for manual review.'
        : 'SANDBOX automated pre-checks passed; awaiting Admin KYC Queue review.',
    };
  }

  async verifyBankAccount(input: BankVerifyInput): Promise<BankVerifyResult> {
    const validIfsc = !input.ifscCode || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(input.ifscCode);
    const hasHandle = Boolean(input.upiId || input.accountLast4);
    return {
      verified: validIfsc && hasHandle,
      reference: `SANDBOX-BANK-${uuidv4().slice(0, 8).toUpperCase()}`,
    };
  }

  async getVerificationStatus(providerRef: string): Promise<KycStatusResult> {
    return {
      providerRef,
      status: 'PENDING_REVIEW',
      detail: 'SANDBOX status pending Admin Console approval.',
    };
  }
}
