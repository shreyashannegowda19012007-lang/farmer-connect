-- Phase 3: Traveller Profiles, Trips (PostGIS LineString), PickupSlots, Cart, Atomic Reservations, BookingGroup & HandoverRecords

-- Extend OrderStatus enum
ALTER TYPE "OrderStatus" ADD VALUE 'RESERVED';
ALTER TYPE "OrderStatus" ADD VALUE 'READY_FOR_PICKUP';
ALTER TYPE "OrderStatus" ADD VALUE 'PICKED_UP';
ALTER TYPE "OrderStatus" ADD VALUE 'NO_SHOW';

-- New Phase 3 enums
CREATE TYPE "FulfillmentMode" AS ENUM ('B2B_DELIVERY', 'ROUTE_PICKUP');
CREATE TYPE "VehicleType" AS ENUM ('TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'VAN', 'OTHER');
CREATE TYPE "TripStatus" AS ENUM ('PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED');

-- Extend AuditAction enum
ALTER TYPE "AuditAction" ADD VALUE 'TRIP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRIP_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'TRIP_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'CART_RESERVED';
ALTER TYPE "AuditAction" ADD VALUE 'RESERVATION_EXPIRED';
ALTER TYPE "AuditAction" ADD VALUE 'BOOKING_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'HANDOVER_OTP_GENERATED';
ALTER TYPE "AuditAction" ADD VALUE 'HANDOVER_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE 'ORDER_NO_SHOW';

-- TravellerProfile
CREATE TABLE "TravellerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "defaultVehicleType" "VehicleType" NOT NULL DEFAULT 'SEDAN',
    "vehicleNumber" TEXT,
    "emergencyContact" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TravellerProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TravellerProfile_userId_key" ON "TravellerProfile"("userId");
ALTER TABLE "TravellerProfile"
    ADD CONSTRAINT "TravellerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Trip
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "travellerId" TEXT NOT NULL,
    "originName" TEXT NOT NULL,
    "originLat" DOUBLE PRECISION NOT NULL,
    "originLng" DOUBLE PRECISION NOT NULL,
    "destinationName" TEXT NOT NULL,
    "destinationLat" DOUBLE PRECISION NOT NULL,
    "destinationLng" DOUBLE PRECISION NOT NULL,
    "departureTime" TIMESTAMP(3) NOT NULL,
    "estimatedArrivalTime" TIMESTAMP(3),
    "vehicleType" "VehicleType" NOT NULL DEFAULT 'SEDAN',
    "corridorRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "encodedPolyline" TEXT,
    "routeDistanceMeters" INTEGER,
    "routeDurationSeconds" INTEGER,
    "routeGeo" geography(LineString, 4326),
    "status" "TripStatus" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Trip_corridorRadiusKm_check" CHECK ("corridorRadiusKm" > 0 AND "corridorRadiusKm" <= 50)
);
CREATE INDEX "Trip_travellerId_status_departureTime_idx" ON "Trip"("travellerId", "status", "departureTime");
CREATE INDEX "Trip_routeGeo_idx" ON "Trip" USING GIST ("routeGeo");
ALTER TABLE "Trip"
    ADD CONSTRAINT "Trip_travellerId_fkey" FOREIGN KEY ("travellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PickupSlot
CREATE TABLE "PickupSlot" (
    "id" TEXT NOT NULL,
    "produceId" TEXT NOT NULL,
    "farmId" TEXT,
    "slotStart" TIMESTAMP(3) NOT NULL,
    "slotEnd" TIMESTAMP(3) NOT NULL,
    "maxBookings" INTEGER NOT NULL DEFAULT 5,
    "bookedCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PickupSlot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PickupSlot_window_capacity_check" CHECK (
        "slotEnd" > "slotStart" AND "maxBookings" > 0 AND "bookedCount" >= 0 AND "bookedCount" <= "maxBookings"
    )
);
CREATE INDEX "PickupSlot_produceId_slotStart_slotEnd_idx" ON "PickupSlot"("produceId", "slotStart", "slotEnd");
ALTER TABLE "PickupSlot"
    ADD CONSTRAINT "PickupSlot_produceId_fkey" FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PickupSlot"
    ADD CONSTRAINT "PickupSlot_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CartItem
CREATE TABLE "CartItem" (
    "id" TEXT NOT NULL,
    "travellerId" TEXT NOT NULL,
    "tripId" TEXT,
    "produceId" TEXT NOT NULL,
    "pickupSlotId" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CartItem_qty_price_check" CHECK ("quantity" > 0 AND "unitPrice" > 0)
);
CREATE UNIQUE INDEX "CartItem_travellerId_produceId_key" ON "CartItem"("travellerId", "produceId");
CREATE INDEX "CartItem_travellerId_idx" ON "CartItem"("travellerId");
ALTER TABLE "CartItem"
    ADD CONSTRAINT "CartItem_travellerId_fkey" FOREIGN KEY ("travellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem"
    ADD CONSTRAINT "CartItem_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CartItem"
    ADD CONSTRAINT "CartItem_produceId_fkey" FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem"
    ADD CONSTRAINT "CartItem_pickupSlotId_fkey" FOREIGN KEY ("pickupSlotId") REFERENCES "PickupSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- BookingGroup
CREATE TABLE "BookingGroup" (
    "id" TEXT NOT NULL,
    "travellerId" TEXT NOT NULL,
    "tripId" TEXT,
    "totalAmountPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingGroup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingGroup_amount_check" CHECK ("totalAmountPaise" >= 0)
);
CREATE INDEX "BookingGroup_travellerId_createdAt_idx" ON "BookingGroup"("travellerId", "createdAt");
ALTER TABLE "BookingGroup"
    ADD CONSTRAINT "BookingGroup_travellerId_fkey" FOREIGN KEY ("travellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingGroup"
    ADD CONSTRAINT "BookingGroup_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Extend Order table backward-compatibly
ALTER TABLE "Order"
    ADD COLUMN "fulfillmentMode" "FulfillmentMode" NOT NULL DEFAULT 'B2B_DELIVERY',
    ADD COLUMN "tripId" TEXT,
    ADD COLUMN "bookingGroupId" TEXT,
    ADD COLUMN "pickupSlotId" TEXT,
    ADD COLUMN "pickupWindowStart" TIMESTAMP(3),
    ADD COLUMN "pickupWindowEnd" TIMESTAMP(3),
    ADD COLUMN "reservationExpiresAt" TIMESTAMP(3),
    ADD COLUMN "noShowMarkedAt" TIMESTAMP(3),
    ADD COLUMN "cancellationFeePaise" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Order_tripId_idx" ON "Order"("tripId");
CREATE INDEX "Order_bookingGroupId_idx" ON "Order"("bookingGroupId");
CREATE INDEX "Order_fulfillmentMode_status_idx" ON "Order"("fulfillmentMode", "status");
CREATE INDEX "Order_status_reservationExpiresAt_idx" ON "Order"("status", "reservationExpiresAt");
ALTER TABLE "Order"
    ADD CONSTRAINT "Order_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order"
    ADD CONSTRAINT "Order_bookingGroupId_fkey" FOREIGN KEY ("bookingGroupId") REFERENCES "BookingGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order"
    ADD CONSTRAINT "Order_pickupSlotId_fkey" FOREIGN KEY ("pickupSlotId") REFERENCES "PickupSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- StockReservation
CREATE TABLE "StockReservation" (
    "id" TEXT NOT NULL,
    "travellerId" TEXT NOT NULL,
    "produceId" TEXT NOT NULL,
    "pickupSlotId" TEXT,
    "orderId" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockReservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StockReservation_qty_check" CHECK ("quantity" > 0)
);
CREATE INDEX "StockReservation_produceId_status_expiresAt_idx" ON "StockReservation"("produceId", "status", "expiresAt");
CREATE INDEX "StockReservation_travellerId_status_idx" ON "StockReservation"("travellerId", "status");
ALTER TABLE "StockReservation"
    ADD CONSTRAINT "StockReservation_travellerId_fkey" FOREIGN KEY ("travellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockReservation"
    ADD CONSTRAINT "StockReservation_produceId_fkey" FOREIGN KEY ("produceId") REFERENCES "Produce"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockReservation"
    ADD CONSTRAINT "StockReservation_pickupSlotId_fkey" FOREIGN KEY ("pickupSlotId") REFERENCES "PickupSlot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StockReservation"
    ADD CONSTRAINT "StockReservation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- HandoverRecord
CREATE TABLE "HandoverRecord" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "pickupOtpHash" TEXT NOT NULL,
    "pickupOtpCiphertext" TEXT,
    "qrToken" TEXT NOT NULL,
    "otpExpiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verificationMethod" TEXT,
    "handoverLat" DOUBLE PRECISION,
    "handoverLng" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HandoverRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HandoverRecord_orderId_key" ON "HandoverRecord"("orderId");
CREATE UNIQUE INDEX "HandoverRecord_qrToken_key" ON "HandoverRecord"("qrToken");
ALTER TABLE "HandoverRecord"
    ADD CONSTRAINT "HandoverRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HandoverRecord"
    ADD CONSTRAINT "HandoverRecord_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
