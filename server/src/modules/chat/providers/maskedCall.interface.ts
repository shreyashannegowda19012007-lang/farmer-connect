export interface MaskedCallInput {
  orderId: string;
  callerPhone: string;
  calleePhone: string;
  maxDurationSeconds: number;
}

export interface MaskedCallResult {
  provider: string;
  providerSessionId: string;
  virtualNumber: string;
  expiresAt: Date;
  status: 'INITIATED' | 'CONNECTED';
}

export interface IMaskedCallProvider {
  readonly providerName: string;
  initiateCall(input: MaskedCallInput): Promise<MaskedCallResult>;
}
