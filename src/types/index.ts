export type Role = 'FARMER' | 'FPO' | 'BUYER' | 'TRAVELLER' | 'ADMIN';

export interface User {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  phoneVerified?: boolean;
  role: Role;
  location?: string | null;
  verificationStatus?: string;
}

export interface Produce {
  id: string;
  crop: string;
  quantity: number;
  harvestDate: string;
  location: string;
  qualityGrade: string;
  expectedPrice: number;
  status: 'AVAILABLE' | 'COMMITTED' | 'SOLD';
  supplier?: {
    id: string;
    name: string;
    location: string;
  };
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

export interface Order {
  id: string;
  produceId: string;
  requirementId?: string | null;
  agreedQuantity: number;
  agreedPrice: number;
  status: 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'PICKUP' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';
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
    crop: string;
  };
  events?: OrderEvent[];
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
  idempotencyKey: string;
  failureReason?: string;
  completedAt?: string;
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
