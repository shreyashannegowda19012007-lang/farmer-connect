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
  isSuspended?: boolean;
  suspendedReason?: string | null;
  averageRating?: number;
  ratingCount?: number;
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
  supplierId?: string;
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
  bulkDiscountTiers?: BulkDiscountTier[] | null;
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
  supplierRating?: number;
  supplierRatingCount?: number;
  rankingScore?: number;
  scoreBreakdown?: {
    distanceDetourScore: number;
    freshnessScore: number;
    trustRatingScore: number;
    priceFitScore: number;
  };
  explanationTags?: string[];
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
    averageRating?: number;
    ratingCount?: number;
  };
  supplier?: {
    id?: string;
    name: string;
    email?: string;
    location?: string;
    averageRating?: number;
    ratingCount?: number;
  };
  produce?: {
    id?: string;
    crop: string;
    unit?: ProduceUnit;
    pickupPointName?: string | null;
    pickupInstructions?: string | null;
    managedByFpoId?: string | null;
    bulkDiscountTiers?: BulkDiscountTier[] | null;
  };
  shipment?: LogisticsShipmentItem | null;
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
    rankingScore?: number;
    explanationTags?: string[];
  }[];
  matchedProduce?: {
    produceId: string;
    supplierName: string;
    supplierVerified?: boolean;
    supplierRating?: number;
    supplierRatingCount?: number;
    location: string;
    availableQuantity: number;
    price: number;
    rankingScore?: number;
    scoreBreakdown?: {
      distanceDetourScore: number;
      freshnessScore: number;
      trustRatingScore: number;
      priceFitScore: number;
    };
    explanationTags?: string[];
  }[];
}

export interface ChatMessageItem {
  id: string;
  roomId: string;
  senderId: string;
  body: string;
  originalRedacted: boolean;
  attachmentUrl?: string | null;
  readAt?: string | null;
  createdAt: string;
  sender: {
    id: string;
    name: string;
    role: Role;
  };
}

export interface OrderChatRoomData {
  room: {
    id: string;
    orderId: string;
    status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
    closedAt?: string | null;
    crop: string;
    orderStatus: OrderStatus;
    counterparty: {
      id: string;
      name: string;
      role: Role;
    };
  };
  unreadCount: number;
  messages: ChatMessageItem[];
}

export interface NotificationLogItem {
  id: string;
  userId: string;
  channel: 'PUSH' | 'SMS' | 'WHATSAPP' | 'EMAIL' | 'IN_APP';
  templateKey: string;
  title: string;
  body: string;
  payload?: Record<string, unknown> | null;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'READ';
  readAt?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

export interface NotificationPreferenceItem {
  id: string;
  userId: string;
  pushEnabled: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  quietHoursStart?: number | null;
  quietHoursEnd?: number | null;
}

export interface ReviewItem {
  id: string;
  orderId: string;
  reviewerId: string;
  revieweeId: string;
  rating: number;
  comment?: string | null;
  tags?: string[] | null;
  isHidden: boolean;
  createdAt: string;
  reviewer?: { id: string; name: string; role: Role };
  reviewee?: { id: string; name: string; role: Role; averageRating?: number; ratingCount?: number };
  produce?: { id: string; crop: string } | null;
}

export type DisputeReasonType =
  | 'QUALITY_MISMATCH'
  | 'QUANTITY_SHORTAGE'
  | 'NO_SHOW_DISPUTE'
  | 'LATE_PICKUP'
  | 'PAYMENT_ISSUE'
  | 'DAMAGED_PRODUCE'
  | 'HARASSMENT'
  | 'OTHER';

export type DisputeStatusType =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'AWAITING_EVIDENCE'
  | 'RESOLVED_REFUND_FULL'
  | 'RESOLVED_REFUND_PARTIAL'
  | 'RESOLVED_PAYOUT_RELEASED'
  | 'DISMISSED';

export interface DisputeTimelineItem {
  id: string;
  disputeId: string;
  actorId?: string | null;
  actorRole?: Role | null;
  eventType: string;
  note: string;
  isInternal: boolean;
  createdAt: string;
  actor?: { id: string; name: string; role: Role } | null;
}

export interface DisputeItem {
  id: string;
  disputeCode: string;
  orderId: string;
  raisedById: string;
  againstUserId: string;
  assignedAdminId?: string | null;
  reason: DisputeReasonType;
  status: DisputeStatusType;
  description: string;
  requestedRefundPaise?: number | null;
  resolvedRefundPaise?: number | null;
  evidenceUrls?: string[] | null;
  resolutionNotes?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  order?: {
    id: string;
    status: OrderStatus;
    agreedQuantity?: number;
    agreedPrice?: number;
    produce?: { id?: string; crop: string };
    payments?: Array<{ id: string; amount: number; refundedAmountPaise: number; status: string }>;
    farmerPayout?: {
      id: string;
      status: string;
      grossAmountPaise: number;
      netPayoutPaise: number;
      failureReason?: string | null;
    } | null;
  };
  raisedBy?: { id: string; name: string; role: Role };
  againstUser?: { id: string; name: string; role: Role };
  assignedAdmin?: { id: string; name: string; role: Role } | null;
  timeline?: DisputeTimelineItem[];
}

export interface SupportTicketItem {
  id: string;
  ticketCode: string;
  userId: string;
  orderId?: string | null;
  disputeId?: string | null;
  assignedAdminId?: string | null;
  subject: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_ON_USER' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  user?: { id: string; name: string; role: Role };
  order?: { id: string; status: OrderStatus; produce?: { crop: string } } | null;
  dispute?: { id: string; disputeCode: string; status: DisputeStatusType } | null;
  messages: Array<{
    id: string;
    ticketId: string;
    senderId: string;
    body: string;
    isInternalNote: boolean;
    createdAt: string;
    sender: { id: string; name: string; role: Role };
  }>;
}

export interface AdminOpsOverview {
  openDisputesCount: number;
  openSupportTicketsCount: number;
  urgentSupportTicketsCount: number;
  openAbuseReportsCount: number;
  pendingKycCount: number;
  heldPayoutsCount: number;
  heldPayoutsPaise: number;
  suspendedUsersCount: number;
  grossGmvPaise: number;
  netGmvPaise: number;
  lastReconciliationRun?: ReconciliationRunItem | null;
}

export interface AdminUserDirectoryItem {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role: Role;
  location?: string | null;
  verificationStatus: VerificationStatus;
  isSuspended: boolean;
  suspendedReason?: string | null;
  suspendedAt?: string | null;
  averageRating: number;
  ratingCount: number;
  createdAt: string;
  _count: {
    ordersAsBuyer: number;
    ordersAsSupplier: number;
    disputesRaised: number;
  };
}

export interface AbuseReportItem {
  id: string;
  category: string;
  details: string;
  status: 'OPEN' | 'REVIEWING' | 'ACTION_TAKEN' | 'DISMISSED';
  resolutionNote?: string | null;
  createdAt: string;
  reporter: { id: string; name: string; role: Role };
  reportedUser?: { id: string; name: string; role: Role; isSuspended: boolean } | null;
  order?: { id: string; status: OrderStatus } | null;
  review?: { id: string; rating: number; comment?: string | null; isHidden: boolean } | null;
  chatMessage?: { id: string; body: string; originalRedacted: boolean } | null;
}

export type PilotStage = 'CLOSED_BETA' | 'OPEN_CORRIDOR' | 'PAUSED';

export interface PilotCorridorConfig {
  id?: string;
  code: string;
  name: string;
  stage: PilotStage;
  isActive: boolean;
  centerLat: number;
  centerLng: number;
  corridorRadiusKm: number;
  payoutSlaHours?: number;
  targetVerifiedFarmers?: number;
  targetMonthlyBookings?: number;
  targetPickupCompletionBps?: number;
  targetPaymentSuccessBps?: number;
  targetPayoutSlaBps?: number;
  targetAppRating?: number;
}

export interface BetaInviteCodeItem {
  id: string;
  code: string;
  allowedRole: Role | null;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  expiresAt?: string | null;
  createdAt: string;
  corridor?: { code: string; name: string };
}

export interface FeatureFlagItem {
  id: string;
  key: string;
  description?: string | null;
  enabled: boolean;
  rolloutPercent: number;
  updatedAt: string;
}

export interface PilotSnapshotItem {
  id: string;
  corridorId: string;
  snapshotDate: string;
  activeVerifiedFarmers: number;
  bookingsCount30d: number;
  pickupCompletedCount: number;
  pickupEligibleCount: number;
  pickupCompletionRateBps: number;
  noShowCount: number;
  noShowRateBps: number;
  paymentSucceededCount: number;
  paymentAttemptedCount: number;
  paymentSuccessRateBps: number;
  payoutOnTimeCount: number;
  payoutTotalCount: number;
  payoutSlaRateBps: number;
  averageAppRating: number;
  openSupportTickets: number;
  openDisputes: number;
  gmvPaise: number;
  platformRevenuePaise: number;
  refundedPaise: number;
  allTargetsMet: boolean;
}

export interface PilotKpiDashboardData {
  corridor: PilotCorridorConfig;
  liveKpis: {
    activeVerifiedFarmers: number;
    bookingsCount30d: number;
    pickupCompletedCount: number;
    pickupEligibleCount: number;
    pickupCompletionRateBps: number;
    noShowCount: number;
    noShowRateBps: number;
    paymentSucceededCount: number;
    paymentAttemptedCount: number;
    paymentSuccessRateBps: number;
    payoutOnTimeCount: number;
    payoutTotalCount: number;
    payoutSlaRateBps: number;
    averageAppRating: number;
    reviewCount: number;
    openSupportTickets: number;
    openDisputes: number;
    allTargetsMet: boolean;
    fourWeekExitCriteriaMet: boolean;
  };
  targets: {
    activeVerifiedFarmers: { current: number; target: number; status: 'PASS' | 'BELOW_TARGET' };
    bookings30d: { current: number; target: number; status: 'PASS' | 'BELOW_TARGET' };
    pickupCompletion: { currentBps: number; targetBps: number; status: 'PASS' | 'BELOW_TARGET' };
    paymentSuccess: { currentBps: number; targetBps: number; status: 'PASS' | 'BELOW_TARGET' };
    payoutSla: { currentBps: number; targetBps: number; status: 'PASS' | 'BELOW_TARGET' };
    appRating: { current: number; target: number; reviewCount: number; status: 'PASS' | 'BELOW_TARGET' };
  };
  unitEconomics: {
    gmvPaise: number;
    refundedPaise: number;
    netGmvPaise: number;
    averageBasketPaise: number;
    platformCommissionPaise: number;
    gstCollectedPaise: number;
    estimatedGatewayFeePaise: number;
    netContributionMarginPaise: number;
  };
  snapshots: PilotSnapshotItem[];
}

export type AiExecutionMode = 'LIVE_AI' | 'STATISTICAL_MODEL' | 'FALLBACK_SIMULATION';

export interface QualityAssessmentItem {
  id: string;
  cropHint?: string | null;
  predictedCrop: string;
  predictedGrade: string;
  freshnessScore: number;
  defectTags: string[];
  confidenceScore: number;
  source: string;
  mode: AiExecutionMode;
  provider: string;
  modelVersion: string;
  latencyMs: number;
  groundTruthGrade?: string | null;
  imageUrl?: string | null;
  createdAt: string;
}

export interface PriceGuidanceData {
  crop: string;
  grade: string;
  region: string;
  mode: AiExecutionMode;
  provider: string;
  modelVersion: string;
  sampleCount: number;
  confidenceScore: number;
  metrics: {
    currentPricePaise: number;
    movingAvg7dPaise: number;
    movingAvg30dPaise: number;
    projected7dPaise: number;
    trendDeltaPct: number;
    recommendation: string;
    iqrBandPaise: {
      min: number;
      recommended: number;
      max: number;
    };
  };
  historySeries: Array<{ date: string; actualPaise: number; ma7Paise: number }>;
  forecastSeries: Array<{ date: string; predictedPaise: number; lowerPaise: number; upperPaise: number }>;
  disclosure: string;
}

export interface DemandForecastData {
  crop: string;
  corridorCode: string;
  horizonDays: number;
  mode: AiExecutionMode;
  provider: string;
  modelVersion: string;
  sampleCount: number;
  summary: {
    avgDailyDemandKg: number;
    predictedHorizonDemandKg: number;
    currentSupplyKg: number;
    openRequirementKg: number;
    supplyGapKg: number;
    recommendedListingWindow: string;
  };
  factors: Array<{ name: string; weight: string; detail: string }>;
  dailyForecast: Array<{
    date: string;
    dayOfWeek: string;
    predictedDemandKg: number;
    seasonalFactor: number;
  }>;
  disclosure: string;
}

export interface UserRecommendationItem {
  id: string;
  type: 'CROP_LISTING_PRICE' | 'DEMAND_OPPORTUNITY' | 'CORRIDOR_PRODUCE' | 'REORDER_SUGGESTION';
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: string | null;
  score: number;
  reasonTags: string[];
  createdAt: string;
}

export interface AiModelEvaluationItem {
  id: string;
  featureName: string;
  modelVersion: string;
  mode: AiExecutionMode;
  sampleCount: number;
  primaryMetricName: string;
  primaryMetricValue: number;
  targetThreshold: number;
  passedTarget: boolean;
  details: Record<string, unknown>;
  evaluatedAt: string;
}

export interface AdminAnalyticsOverview {
  windowDays: number;
  totalEvents: number;
  activeUsers: { dau: number; wau: number; mau: number };
  ordersCount: number;
  completedOrdersCount: number;
  grossGmvPaise: number;
  netGmvPaise: number;
  cohortRetention: {
    uniqueBuyers: number;
    repeatBuyers: number;
    repeatBuyerRatePct: number;
    verifiedFarmers: number;
    activeVerifiedFarmers: number;
    verifiedFarmerRetentionPct: number;
  };
  latestAiEvaluations: AiModelEvaluationItem[];
}

export interface AnalyticsFunnelStep {
  step: string;
  label: string;
  count: number;
  stepConversionPct: number;
  overallConversionPct: number;
}

export interface BulkDiscountTier {
  minQty: number;
  discountBps: number;
}

export interface ShipmentPingItem {
  id: string;
  shipmentId: string;
  latitude: number;
  longitude: number;
  speedKmh?: number | null;
  headingDeg?: number | null;
  status: string;
  recordedAt: string;
}

export interface LogisticsShipmentItem {
  id: string;
  orderId: string;
  provider: 'MOCK' | 'PORTER' | 'DELHIVERY' | 'SHADOWFAX' | string;
  externalTrackingId: string;
  awbNumber?: string | null;
  driverName?: string | null;
  vehicleNumber?: string | null;
  maskedDriverPhone?: string | null;
  status: 'CREATED' | 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | 'CANCELLED' | string;
  currentLat?: number | null;
  currentLng?: number | null;
  etaMinutes?: number | null;
  lastPingAt?: string | null;
  deliveredAt?: string | null;
  pings?: ShipmentPingItem[];
}

export interface PublicCorridorItem {
  id: string;
  code: string;
  name: string;
  cityOrigin: string;
  cityDestination: string;
  state: string;
  highwayCode?: string | null;
  stage: PilotStage;
  defaultMapsProvider: 'MOCK' | 'GOOGLE' | 'MAPBOX' | 'OLA_MAPS' | 'OSRM' | string;
  centerLat: number;
  centerLng: number;
  corridorRadiusKm: number;
  activeProduceCount: number;
  launchedAt?: string | null;
}

export interface B2bStandingOrderItem {
  id: string;
  buyerId: string;
  supplierId: string;
  produceId?: string | null;
  crop: string;
  qualityGrade: string;
  quantityPerCycle: number;
  maxPricePaisePerKg: number;
  cadence: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | string;
  deliveryLocation: string;
  corridorCode?: string | null;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | string;
  nextRunAt: string;
  lastRunAt?: string | null;
  totalCyclesExecuted: number;
  buyer?: { id: string; name: string; location?: string | null };
  supplier?: { id: string; name: string; location?: string | null; verificationStatus?: string };
  produce?: {
    id: string;
    crop: string;
    quantity: number;
    expectedPrice: number;
    bulkDiscountTiers?: BulkDiscountTier[] | null;
  } | null;
}

export interface MapsTelemetryData {
  activeGlobalProvider: string;
  summary: {
    totalRequests: number;
    cacheHits: number;
    cacheMisses: number;
    cacheHitRatePct: number;
    totalEstimatedCostPaise: number;
    googleCounterfactualPaise: number;
    projectedSavingsPaise: number;
    projectedSavingsPct: number;
  };
  providerCatalog: Array<{
    provider: string;
    label: string;
    costPerUncachedReqPaise: number;
    requiresKey: boolean;
    configured: boolean;
  }>;
  byProvider: Array<{
    provider: string;
    requests: number;
    cacheHits: number;
    cacheMisses: number;
    avgLatencyMs: number;
    totalEstimatedCostPaise: number;
    unitCostPaise: number;
  }>;
  corridors: Array<{
    code: string;
    name: string;
    cityOrigin: string;
    cityDestination: string;
    defaultMapsProvider: string;
  }>;
  disclosure: string;
}

export interface ScaleReadinessData {
  architectureMode: string;
  database: {
    mode: string;
    readReplicaConfigured: boolean;
    writeTarget: string;
    readTarget: string;
  };
  redis: {
    healthy: boolean;
    usedMemoryHuman: string;
    keyspaceHits: number;
    keyspaceMisses: number;
    cacheHitRatePct: number;
  };
  queues: Array<{
    name: string;
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
  }>;
  moduleLatencies: Array<{
    module: string;
    sampleCount: number;
    p50Ms: number;
    p95Ms: number;
    avgMs: number;
  }>;
  splitAdvisor: Array<{
    module: string;
    p95Ms: number;
    sampleCount: number;
    pendingQueueDepth: number;
    recommendation: string;
    rationale: string;
  }>;
  finops: {
    monthlyBudgetUsd: number;
    estimatedMonthlySpendUsd: number;
    budgetUtilizationPct: number;
    status: string;
    costAllocationTags: string[];
    recommendations: string[];
  };
}


