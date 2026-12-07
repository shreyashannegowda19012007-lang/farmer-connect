export interface InitiateKycInput {
  farmerId: string;
  displayName: string;
  documentCount: number;
  upiId?: string | null;
  ifscCode?: string | null;
}

export interface InitiateKycResult {
  providerRef: string;
  providerMode: 'SANDBOX' | 'EXTERNAL';
  summary: string;
  checksPassed: boolean;
}

export interface BankVerifyInput {
  accountLast4?: string | null;
  ifscCode?: string | null;
  upiId?: string | null;
}

export interface BankVerifyResult {
  verified: boolean;
  reference: string;
}

export interface KycStatusResult {
  providerRef: string;
  status: 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
  detail: string;
}

export interface KycProvider {
  initiateVerification(input: InitiateKycInput): Promise<InitiateKycResult>;
  verifyBankAccount(input: BankVerifyInput): Promise<BankVerifyResult>;
  getVerificationStatus(providerRef: string): Promise<KycStatusResult>;
}
