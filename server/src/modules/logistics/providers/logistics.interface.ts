import { LogisticsProviderType, ShipmentStatus } from '@prisma/client';

export interface CreateShipmentInput {
  orderId: string;
  pickupLocation: string;
  pickupLat: number;
  pickupLng: number;
  dropLocation: string;
  crop: string;
  quantityKg: number;
}

export interface ProviderShipmentCreated {
  provider: LogisticsProviderType;
  externalTrackingId: string;
  awbNumber: string;
  driverName: string;
  vehicleNumber: string;
  maskedDriverPhone: string;
  status: ShipmentStatus;
  etaMinutes: number;
  isSimulation: boolean;
}

export interface ProviderTrackingSnapshot {
  externalTrackingId: string;
  status: ShipmentStatus;
  latitude: number;
  longitude: number;
  etaMinutes: number;
  isSimulation: boolean;
}

export interface LogisticsProvider {
  readonly providerType: LogisticsProviderType;
  createShipment(input: CreateShipmentInput): Promise<ProviderShipmentCreated>;
  cancelShipment(externalTrackingId: string): Promise<{ cancelled: boolean }>;
  getTrackingStatus(externalTrackingId: string): Promise<ProviderTrackingSnapshot>;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
}
