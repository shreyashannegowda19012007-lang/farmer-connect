import crypto from 'crypto';
import { LogisticsProviderType, ShipmentStatus } from '@prisma/client';
import { ENV } from '../../../config/env';
import {
  CreateShipmentInput,
  LogisticsProvider,
  ProviderShipmentCreated,
  ProviderTrackingSnapshot,
} from './logistics.interface';

export function verifyHmacSha256Signature(
  rawBody: Buffer,
  signatureHeader: string,
  secret: string
): boolean {
  if (!rawBody || !signatureHeader || !secret) return false;
  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!/^[a-fA-F0-9]{64}$/.test(cleanSig)) return false;

  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(cleanSig.toLowerCase(), 'utf8');
  const b = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class MockLogisticsProvider implements LogisticsProvider {
  readonly providerType = LogisticsProviderType.MOCK;

  async createShipment(input: CreateShipmentInput): Promise<ProviderShipmentCreated> {
    const shortOrder = input.orderId.replace(/-/g, '').slice(0, 6).toUpperCase();
    const randHex = crypto.randomBytes(2).toString('hex').toUpperCase();
    return {
      provider: LogisticsProviderType.MOCK,
      externalTrackingId: `MOCK-TRK-${shortOrder}-${randHex}`,
      awbNumber: `FC-MOCK-${shortOrder}`,
      driverName: 'Manjunath K (Mock Partner)',
      vehicleNumber: 'KA-01-HG-7782',
      maskedDriverPhone: '+91-XXXX-7782',
      status: ShipmentStatus.ASSIGNED,
      etaMinutes: Math.max(45, Math.min(240, Math.round(45 + input.quantityKg * 0.2))),
      isSimulation: true,
    };
  }

  async cancelShipment(_externalTrackingId: string): Promise<{ cancelled: boolean }> {
    return { cancelled: true };
  }

  async getTrackingStatus(externalTrackingId: string): Promise<ProviderTrackingSnapshot> {
    return {
      externalTrackingId,
      status: ShipmentStatus.IN_TRANSIT,
      latitude: 12.7409,
      longitude: 77.2797,
      etaMinutes: 35,
      isSimulation: true,
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    const secret =
      ENV.LOGISTICS_WEBHOOK_SECRET ||
      process.env.LOGISTICS_WEBHOOK_SECRET ||
      'dev-logistics-webhook-secret-local';
    return verifyHmacSha256Signature(rawBody, signatureHeader, secret);
  }
}
