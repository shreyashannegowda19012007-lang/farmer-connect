-- Phase 4: Payments, Escrow, Webhooks, Refunds, Payouts, GST Invoicing & Reconciliation

-- 1. New Enums
DO $$ BEGIN CREATE TYPE "PayoutStatus" AS ENUM ('SCHEDULED', 'PROCESSING', 'TRANSFERRED', 'FAILED', 'REVERSED', 'ON_HOLD'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RefundStatus" AS ENUM ('INITIATED', 'PROCESSING', 'PROCESSED', 'FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "RefundReason" AS ENUM ('TRAVELLER_FREE_CANCEL', 'TRAVELLER_LATE_CANCEL', 'BUYER_CANCEL', 'FARMER_CANCEL', 'NO_SHOW', 'DISPUTE_RESOLUTION', 'ADMIN_OVERRIDE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SettlementBatchStatus" AS ENUM ('OPEN', 'PROCESSING', 'COMPLETED', 'PARTIAL_FAILURE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ReconciliationStatus" AS ENUM ('MATCHED', 'DISCREPANCY_FOUND', 'FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "WebhookStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend AuditAction Enum
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WEBHOOK_RECEIVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WEBHOOK_SIGNATURE_INVALID';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYOUT_SCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYOUT_TRANSFERRED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYOUT_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REFUND_INITIATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REFUND_PROCESSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SETTLEMENT_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECONCILIATION_RUN';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECONCILIATION_DISCREPANCY';

-- 3. Extend FarmerProfile
ALTER TABLE "FarmerProfile"
  ADD COLUMN IF NOT EXISTS "razorpayLinkedAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "gstin" TEXT,
  ADD COLUMN IF NOT EXISTS "panMasked" TEXT,
  ADD COLUMN IF NOT EXISTS "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "FarmerProfile_razorpayLinkedAccountId_key" ON "FarmerProfile"("razorpayLinkedAccountId");

-- 4. Extend Payment
ALTER TABLE "Payment"
  ALTER COLUMN "provider" SET DEFAULT 'mock',
  ADD COLUMN IF NOT EXISTS "providerOrderId" TEXT,
  ADD COLUMN IF NOT EXISTS "providerPaymentId" TEXT,
  ADD COLUMN IF NOT EXISTS "providerSignature" TEXT,
  ADD COLUMN IF NOT EXISTS "grossAmountPaise" INTEGER,
  ADD COLUMN IF NOT EXISTS "platformFeePaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "gstOnFeePaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "gatewayFeePaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "netFarmerPayoutPaise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "capturedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "refundedAmountPaise" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "Payment_providerOrderId_key" ON "Payment"("providerOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_providerPaymentId_key" ON "Payment"("providerPaymentId");

DO $$ BEGIN
  ALTER TABLE "Payment" ADD CONSTRAINT "chk_payment_refunded_bounds"
    CHECK ("refundedAmountPaise" >= 0 AND "refundedAmountPaise" <= "amount");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Atomic Sequences for GST Invoices & Settlement Batches
CREATE SEQUENCE IF NOT EXISTS gst_invoice_seq START 1;
CREATE SEQUENCE IF NOT EXISTS settlement_batch_seq START 1;

-- 6. WebhookEvent Table
CREATE TABLE IF NOT EXISTS "WebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
  "errorMessage" TEXT,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WebhookEvent_providerEventId_key" ON "WebhookEvent"("providerEventId");
CREATE INDEX IF NOT EXISTS "WebhookEvent_provider_eventType_createdAt_idx" ON "WebhookEvent"("provider", "eventType", "createdAt");

-- 7. SettlementBatch Table
CREATE TABLE IF NOT EXISTS "SettlementBatch" (
  "id" TEXT NOT NULL,
  "batchCode" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "totalPayoutsCount" INTEGER NOT NULL,
  "totalGrossPaise" INTEGER NOT NULL,
  "totalCommissionPaise" INTEGER NOT NULL,
  "totalGstPaise" INTEGER NOT NULL,
  "totalNetPayoutPaise" INTEGER NOT NULL,
  "status" "SettlementBatchStatus" NOT NULL DEFAULT 'OPEN',
  "generatedById" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SettlementBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SettlementBatch_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SettlementBatch_batchCode_key" ON "SettlementBatch"("batchCode");

-- 8. Refund Table
CREATE TABLE IF NOT EXISTS "Refund" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "providerRefundId" TEXT,
  "amountPaise" INTEGER NOT NULL,
  "cancellationFeePaise" INTEGER NOT NULL DEFAULT 0,
  "reason" "RefundReason" NOT NULL,
  "status" "RefundStatus" NOT NULL DEFAULT 'INITIATED',
  "initiatedById" TEXT,
  "notes" TEXT,
  "processedAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Refund_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_refund_positive_amount" CHECK ("amountPaise" > 0 AND "cancellationFeePaise" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "Refund_providerRefundId_key" ON "Refund"("providerRefundId");
CREATE INDEX IF NOT EXISTS "Refund_paymentId_idx" ON "Refund"("paymentId");
CREATE INDEX IF NOT EXISTS "Refund_orderId_idx" ON "Refund"("orderId");
CREATE INDEX IF NOT EXISTS "Refund_status_idx" ON "Refund"("status");

-- 9. FarmerPayout Table
CREATE TABLE IF NOT EXISTS "FarmerPayout" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "farmerId" TEXT NOT NULL,
  "fpoId" TEXT,
  "settlementBatchId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "providerTransferId" TEXT,
  "grossAmountPaise" INTEGER NOT NULL,
  "platformFeePaise" INTEGER NOT NULL,
  "gstOnFeePaise" INTEGER NOT NULL,
  "netPayoutPaise" INTEGER NOT NULL,
  "status" "PayoutStatus" NOT NULL DEFAULT 'SCHEDULED',
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "transferredAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FarmerPayout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FarmerPayout_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FarmerPayout_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FarmerPayout_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FarmerPayout_fpoId_fkey" FOREIGN KEY ("fpoId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FarmerPayout_settlementBatchId_fkey" FOREIGN KEY ("settlementBatchId") REFERENCES "SettlementBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "chk_farmer_payout_math" CHECK (
    "grossAmountPaise" > 0
    AND "platformFeePaise" >= 0
    AND "gstOnFeePaise" >= 0
    AND "netPayoutPaise" >= 0
    AND "netPayoutPaise" = "grossAmountPaise" - "platformFeePaise" - "gstOnFeePaise"
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "FarmerPayout_orderId_key" ON "FarmerPayout"("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "FarmerPayout_idempotencyKey_key" ON "FarmerPayout"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "FarmerPayout_providerTransferId_key" ON "FarmerPayout"("providerTransferId");
CREATE INDEX IF NOT EXISTS "FarmerPayout_farmerId_status_idx" ON "FarmerPayout"("farmerId", "status");
CREATE INDEX IF NOT EXISTS "FarmerPayout_settlementBatchId_idx" ON "FarmerPayout"("settlementBatchId");
CREATE INDEX IF NOT EXISTS "FarmerPayout_status_scheduledFor_idx" ON "FarmerPayout"("status", "scheduledFor");

-- 10. GstInvoice Table
CREATE TABLE IF NOT EXISTS "GstInvoice" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "invoiceType" TEXT NOT NULL,
  "issuerName" TEXT NOT NULL,
  "issuerGstin" TEXT NOT NULL,
  "recipientUserId" TEXT NOT NULL,
  "recipientName" TEXT NOT NULL,
  "recipientGstin" TEXT,
  "taxableAmountPaise" INTEGER NOT NULL,
  "cgstRateBps" INTEGER NOT NULL,
  "sgstRateBps" INTEGER NOT NULL,
  "igstRateBps" INTEGER NOT NULL,
  "cgstPaise" INTEGER NOT NULL,
  "sgstPaise" INTEGER NOT NULL,
  "igstPaise" INTEGER NOT NULL,
  "totalTaxPaise" INTEGER NOT NULL,
  "grandTotalPaise" INTEGER NOT NULL,
  "hsnSacCode" TEXT NOT NULL,
  "lineItems" JSONB NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GstInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GstInvoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GstInvoice_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GstInvoice_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "GstInvoice_invoiceNumber_key" ON "GstInvoice"("invoiceNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "GstInvoice_paymentId_invoiceType_key" ON "GstInvoice"("paymentId", "invoiceType");
CREATE INDEX IF NOT EXISTS "GstInvoice_orderId_idx" ON "GstInvoice"("orderId");
CREATE INDEX IF NOT EXISTS "GstInvoice_recipientUserId_issuedAt_idx" ON "GstInvoice"("recipientUserId", "issuedAt");

-- 11. ReconciliationRun Table
CREATE TABLE IF NOT EXISTS "ReconciliationRun" (
  "id" TEXT NOT NULL,
  "runDate" TIMESTAMP(3) NOT NULL,
  "status" "ReconciliationStatus" NOT NULL,
  "checkedPaymentsCount" INTEGER NOT NULL,
  "checkedLedgerEntriesCount" INTEGER NOT NULL,
  "checkedPayoutsCount" INTEGER NOT NULL,
  "checkedRefundsCount" INTEGER NOT NULL,
  "totalCapturedPaise" INTEGER NOT NULL,
  "totalEscrowLockedPaise" INTEGER NOT NULL,
  "totalEscrowReleasedPaise" INTEGER NOT NULL,
  "totalRefundedPaise" INTEGER NOT NULL,
  "totalPayoutsPaise" INTEGER NOT NULL,
  "discrepancyPaise" INTEGER NOT NULL,
  "discrepancies" JSONB NOT NULL,
  "triggeredBy" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReconciliationRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ReconciliationRun_runDate_idx" ON "ReconciliationRun"("runDate");
CREATE INDEX IF NOT EXISTS "ReconciliationRun_status_idx" ON "ReconciliationRun"("status");
