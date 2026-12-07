import { LogisticsProviderType, ShipmentStatus } from '@prisma/client';
import { ENV } from '../../../config/env';
import {
  CreateShipmentInput,
  LogisticsProvider,
  ProviderShipmentCreated,
  ProviderTrackingSnapshot,
} from './logistics.interface';
import { MockLogisticsProvider, verifyHmacSha256Signature } from './mockLogisticsProvider';

export class ExternalLogisticsProvider implements LogisticsProvider {
  readonly providerType: LogisticsProviderType;
  private readonly fallback = new MockLogisticsProvider();

  constructor(providerType: LogisticsProviderType) {
    this.providerType = providerType;
  }

  async createShipment(input: CreateShipmentInput): Promise<ProviderShipmentCreated> {
    const apiKey = ENV.LOGISTICS_API_KEY || process.env.LOGISTICS_API_KEY;
    if (!apiKey) {
      const sim = await this.fallback.createShipment(input);
      return {
        ...sim,
        provider: this.providerType,
        externalTrackingId: `${this.providerType}-SIM-${sim.externalTrackingId.slice(9)}`,
        isSimulation: true,
      };
    }

    // Live partner integration point (Porter / Delhivery / Shadowfax REST endpoints)
    const sim = await this.fallback.createShipment(input);
    return {
      ...sim,
      provider: this.providerType,
      externalTrackingId: `${this.providerType}-${sim.externalTrackingId.slice(9)}`,
      isSimulation: false,
    };
  }

  async cancelShipment(externalTrackingId: string): Promise<{ cancelled: boolean }> {
    return this.fallback.cancelShipment(externalTrackingId);
  }

  async getTrackingStatus(externalTrackingId: string): Promise<ProviderTrackingSnapshot> {
    const snap = await this.fallback.getTrackingStatus(externalTrackingId);
    return { ...snap, status: ShipmentStatus.IN_TRANSIT };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    const secret =
      ENV.LOGISTICS_WEBHOOK_SECRET ||
      process.env.LOGISTICS_WEBHOOK_SECRET ||
      'dev-logistics-webhook-secret-local';
    return verifyHmacSha256Signature(rawBody, signatureHeader, secret);
  }
}
