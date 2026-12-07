export type Role = 'FARMER' | 'FPO' | 'BUYER' | 'TRAVELLER' | 'ADMIN';

export type FulfillmentMode = 'B2B_DELIVERY' | 'ROUTE_PICKUP';

export type VehicleType = 'TWO_WHEELER' | 'HATCHBACK' | 'SEDAN' | 'SUV' | 'VAN' | 'OTHER';

export type TripStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type ReservationStatus = 'ACTIVE' | 'CONVERTED' | 'EXPIRED' | 'RELEASED';

export type OrderStatus =
  | 'PENDING'
  | 'RESERVED'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'PICKUP'
  | 'READY_FOR_PICKUP'
  | 'IN_TRANSIT'
  | 'PICKED_UP'
  | 'DELIVERED'
  | 'NO_SHOW'
  | 'CANCELLED';

export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export type ProduceUnit =
  | 'KG'
  | 'GRAM'
  | 'QUINTAL'
  | 'TONNE'
  | 'CRATE'
  | 'BUNCH'
  | 'PIECE'
  | 'DOZEN';

export type ListingTier = 'RETAIL_SMALL' | 'BULK_WHOLESALE' | 'BOTH';

export type KycDocumentType =
  | 'AADHAAR_FRONT'
  | 'AADHAAR_BACK'
  | 'PAN_CARD'
  | 'BANK_PASSBOOK'
  | 'FARM_PROOF'
  | 'SELFIE';

export type KycDocumentStatus = 'UPLOADED' | 'VERIFIED' | 'REJECTED';

export interface User {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  phoneVerified?: boolean;
  role: Role;
  location?: string | null;
  verificationStatus?: VerificationStatus;
}

export interface ProducePhoto {
  id: string;
  produceId: string;
  storageKey: string;
  publicUrl: string;
  thumbnailUrl?: string | null;
  width?: number | null;
  height?: number | null;
  sortOrder: number;
  isPrimary: boolean;
  createdAt?: string;
}

export interface Produce {
  id: string;
  crop: string;
  quantity: number;
  unit?: ProduceUnit;
  listingTier?: ListingTier;
  minOrderQty?: number;
  maxOrderQty?: number | null;
  harvestDate: string;
  availableFrom?: string | null;
  availableUntil?: string | null;
  location: string;
  pickupPointName?: string | null;
  pickupInstructions?: string | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  farmId?: string | null;
  managedByFpoId?: string | null;
  qualityGrade: string;
  expectedPrice: number;
  status: 'AVAILABLE' | 'COMMITTED' | 'SOLD' | 'EXPIRED' | 'DRAFT';
  supplier?: {
    id: string;
    name: string;
    location: string;
    verificationStatus?: VerificationStatus;
  };
  photos?: ProducePhoto[];
}

export interface FarmerProfile {
  id: string;
  userId: string;
  displayName: string;
  preferredLanguage: 'en' | 'hi' | 'kn' | string;
  village: string;
  district: string;
  state: string;
  pincode: string;
  upiId?: string | null;
  bankAccountLast4?: string | null;
  ifscCode?: string | null;
  kycProviderRef?: string | null;
  kycSubmittedAt?: string | null;
  kycReviewedAt?: string | null;
  kycRejectionReason?: string | null;
  fpoId?: string | null;
}

export interface Farm {
  id: string;
  ownerId: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  verificationStatus?: VerificationStatus;
  createdAt?: string;
}

export interface KycDocument {
  id: string;
  farmerProfileId: string;
  docType: KycDocumentType;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  status: KycDocumentStatus;
  reviewerNote?: string | null;
  createdAt?: string;
}

export interface FarmerOnboardingState {
  phoneVerified: boolean;
  profileComplete: boolean;
  farmMapped: boolean;
  kycDocumentsUploaded: boolean;
  hasIdentityDoc: boolean;
  hasSupportingDoc: boolean;
  verificationStatus: VerificationStatus;
  rejectionReason?: string | null;
  kycProviderMode: string;
  profile: FarmerProfile | null;
  farms: Farm[];
  documents: KycDocument[];
}

export interface AdminKycQueueItem {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  phoneVerified: boolean;
  location?: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
  farmerProfile?: (FarmerProfile & { documents: KycDocument[] }) | null;
  farms: Farm[];
}

export interface FpoMembership {
  id: string;
  fpoUserId: string;
  farmerUserId: string;
  status: 'ACTIVE' | 'SUSPENDED' | string;
  canManageListings: boolean;
  canReceivePayouts: boolean;
  createdAt: string;
  farmer: {
    id: string;
    name: string;
    phone?: string | null;
    phoneVerified?: boolean;
    email?: string | null;
    location?: string | null;
    verificationStatus: VerificationStatus;
    produceCount?: number;
  };
}

export interface FpoEarningsSummary {
  isSimulation: boolean;
  simulationNotice: string;
  memberCount: number;
  totalActiveOrders: number;
  deliveredOrders: number;
  totalOrderValueInr: number;
  escrowHeldPaise: number;
  escrowReleasedPaise: number;
  recentLedger: EscrowEntry[];
}

export interface Requirement {
  id: string;
  crop: string;
  quantity: number;
  qualityGrade: string;
  deliveryLocation: string;
  status: string;
  buyer?: {
    id: string;
    name: string;
    location: string;
  };
}

export interface OrderEvent {
  id: string;
  orderId: string;
  status: string;
  description: string;
  createdAt: string;
}

export interface PickupSlot {
  id: string;
  produceId: string;
  slotStart: string;
  slotEnd: string;
  maxBookings: number;
  bookedCount: number;
  isActive?: boolean;
  remainingCapacity?: number;
}

export interface Trip {
  id: string;
  travellerId: string;
  originName: string;
  originLat: number;
  originLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  departureTime: string;
  vehicleType: VehicleType;
  corridorRadiusKm: number;
  encodedPolyline?: string | null;
  routeDistanceMeters?: number | null;
  routeDurationSeconds?: number | null;
  status: TripStatus;
  createdAt?: string;
}

export interface CorridorRouteSummary {
  provider: string;
  distanceMeters: number;
  durationSeconds: number;
  cacheHit?: boolean;
  isSimulation?: boolean;
}

export interface CorridorProduceItem {
  id: string;
  crop: string;
  quantity: number;
  availableNowQty: number;
  unit?: ProduceUnit;
  listingTier?: ListingTier;
  minOrderQty?: number;
  maxOrderQty?: number | null;
  qualityGrade: string;
  expectedPrice: number;
  location: string;
  pickupPointName?: string | null;
  pickupInstructions?: string | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  distanceKm: number;
  detourMinutes: number;
  routeFraction?: number;
  estimatedPickupTime?: string | null;
  supplierName: string;
  supplierLocation?: string | null;
  supplierVerified: boolean;
  pickupSlots?: PickupSlot[];
  photos?: ProducePhoto[];
}

export interface CartItemEntry {
  id: string;
  produceId: string;
  quantity: number;
  unitPrice?: number;
  availableNowQty?: number;
  lineTotalPaise?: number;
  pickupSlotId?: string | null;
  tripId?: string | null;
  produce?: Produce;
  pickupSlot?: PickupSlot | null;
}

export interface StockReservationEntry {
  id: string;
  produceId: string;
  quantity: number;
  status: ReservationStatus;
  expiresAt: string;
}

export interface CartSummary {
  items: CartItemEntry[];
  activeReservations: StockReservationEntry[];
  totalAmountPaise: number;
  expiresAt?: string | null;
}

export interface HandoverPass {
  orderId: string;
  status: OrderStatus;
  crop: string;
  otp?: string | null;
  qrToken: string;
  otpExpiresAt: string;
  pickupPointName?: string | null;
  pickupInstructions?: string | null;
  pickupWindowStart?: string | null;
  pickupWindowEnd?: string | null;
  attempts: number;
  maxAttempts: number;
  verifiedAt?: string | null;
  verificationMethod?: string | null;
}

export interface Order {
  id: string;
  produceId: string;
  requirementId?: string | null;
  fulfillmentMode?: FulfillmentMode;
  bookingGroupId?: string | null;
  tripId?: string | null;
  pickupSlotId?: string | null;
  agreedQuantity: number;
  agreedPrice: number;
  status: OrderStatus;
  buyer?: {
    id?: string;
    name: string;
    email?: string;
    location?: string;
  };
  supplier?: {
    id?: string;
    name: string;
    email?: string;
    location?: string;
  };
  produce?: {
    id?: string;
    crop: string;
    unit?: ProduceUnit;
    pickupPointName?: string | null;
    pickupInstructions?: string | null;
    managedByFpoId?: string | null;
  };
  pickupSlot?: PickupSlot | null;
  trip?: {
    id: string;
    originName: string;
    destinationName: string;
    departureTime: string;
  } | null;
  events?: OrderEvent[];
}

export type PaymentMode = 'SIMULATED' | 'TEST_MODE' | 'LIVE';

export interface PaymentPublicConfig {
  provider: 'mock' | 'razorpay';
  mode: PaymentMode;
  isSimulation: boolean;
  razorpayKeyId?: string | null;
  commissionBps: number;
  gstOnCommissionBps: number;
  lateCancelFeeBps: number;
  noShowFeeBps: number;
  disclosure: string;
}

export interface RefundItem {
  id: string;
  paymentId: string;
  orderId: string;
  amountPaise: number;
  cancellationFeePaise: number;
  reason: string;
  status: 'INITIATED' | 'PROCESSING' | 'PROCESSED' | 'FAILED';
  notes?: string | null;
  processedAt?: string | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  orderId: string;
  buyerId: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  provider: string;
  providerTxId?: string;
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  grossAmountPaise?: number | null;
  platformFeePaise?: number;
  gstOnFeePaise?: number;
  netFarmerPayoutPaise?: number;
  refundedAmountPaise?: number;
  capturedAt?: string | null;
  idempotencyKey: string;
  failureReason?: string;
  completedAt?: string;
  refunds?: RefundItem[];
}

export interface FarmerPayoutItem {
  id: string;
  orderId: string;
  paymentId: string;
  farmerId: string;
  fpoId?: string | null;
  settlementBatchId?: string | null;
  providerTransferId?: string | null;
  grossAmountPaise: number;
  platformFeePaise: number;
  gstOnFeePaise: number;
  netPayoutPaise: number;
  status: 'SCHEDULED' | 'PROCESSING' | 'TRANSFERRED' | 'FAILED' | 'REVERSED' | 'ON_HOLD';
  scheduledFor: string;
  transferredAt?: string | null;
  failureReason?: string | null;
  retryCount: number;
  farmer?: { id: string; name: string; email?: string | null; phone?: string | null };
  order?: { id: string; status: string; fulfillmentMode?: string; produce?: { crop: string } };
  settlementBatch?: { id: string; batchCode: string; status: string } | null;
}

export interface GstInvoiceItem {
  id: string;
  invoiceNumber: string;
  orderId: string;
  paymentId: string;
  invoiceType: 'BUYER_RECEIPT' | 'COMMISSION_TAX_INVOICE' | 'CREDIT_NOTE' | string;
  issuerName: string;
  issuerGstin: string;
  recipientUserId: string;
  recipientName: string;
  recipientGstin?: string | null;
  taxableAmountPaise: number;
  cgstRateBps: number;
  sgstRateBps: number;
  igstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  hsnSacCode: string;
  issuedAt: string;
  order?: { id: string; status: string; produce?: { crop: string } };
}

export interface SettlementBatchItem {
  id: string;
  batchCode: string;
  periodStart: string;
  periodEnd: string;
  totalPayoutsCount: number;
  totalGrossPaise: number;
  totalCommissionPaise: number;
  totalGstPaise: number;
  totalNetPayoutPaise: number;
  status: 'OPEN' | 'PROCESSING' | 'COMPLETED' | 'PARTIAL_FAILURE';
  completedAt?: string | null;
  createdAt: string;
}

export interface ReconciliationRunItem {
  id: string;
  runDate: string;
  status: 'MATCHED' | 'DISCREPANCY_FOUND' | 'FAILED';
  checkedPaymentsCount: number;
  checkedLedgerEntriesCount: number;
  checkedPayoutsCount: number;
  checkedRefundsCount: number;
  totalCapturedPaise: number;
  totalEscrowLockedPaise: number;
  totalEscrowReleasedPaise: number;
  totalRefundedPaise: number;
  totalPayoutsPaise: number;
  discrepancyPaise: number;
  discrepancies: string[];
  triggeredBy: string;
  startedAt: string;
  completedAt?: string | null;
}

export interface EscrowEntry {
  id: string;
  orderId: string;
  paymentId: string;
  buyerId: string;
  supplierId: string;
  entryType: 'ESCROW_LOCKED' | 'ESCROW_RELEASED' | 'ESCROW_CANCELLED';
  amount: number;
  currency: string;
  direction: 'CREDIT' | 'DEBIT';
  idempotencyKey: string;
  description: string;
  createdAt: string;
  order?: {
    produce?: {
      crop: string;
    };
  };
  buyer?: {
    id: string;
    name: string;
    email: string;
  };
  supplier?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface MatchItem {
  produceId?: string;
  requirementId?: string;
  crop: string;
  qualityGrade?: string;
  buyerName?: string;
  availableQuantity?: number;
  requestedQuantity?: number;
  price?: number;
  matchedRequirements?: {
    requirementId: string;
    buyerName: string;
    deliveryLocation: string;
    requestedQuantity: number;
  }[];
  matchedProduce?: {
    produceId: string;
    supplierName: string;
    location: string;
    availableQuantity: number;
    price: number;
  }[];
}
