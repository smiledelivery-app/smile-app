CREATE TYPE "PickupRequestStatus" AS ENUM ('PENDING_PAYMENT', 'REQUESTED', 'ACCEPTED', 'RIDER_ASSIGNED', 'PICKED_UP', 'DELIVERED', 'CANCELLED');

CREATE TABLE "PickupRequest" (
  "id" TEXT NOT NULL,
  "displayNumber" SERIAL NOT NULL,
  "customerId" TEXT NOT NULL,
  "status" "PickupRequestStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "isDemo" BOOLEAN NOT NULL DEFAULT FALSE,
  "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "paymentReference" TEXT,
  "paidAt" TIMESTAMP(3),
  "itemDescription" VARCHAR(1000) NOT NULL,
  "imageUrl" VARCHAR(2048),
  "pickupContactName" VARCHAR(120) NOT NULL,
  "pickupContactPhone" VARCHAR(32) NOT NULL,
  "deliveryContactName" VARCHAR(120) NOT NULL,
  "deliveryContactPhone" VARCHAR(32) NOT NULL,
  "pickupAddress" VARCHAR(500) NOT NULL,
  "pickupLatitude" DOUBLE PRECISION NOT NULL,
  "pickupLongitude" DOUBLE PRECISION NOT NULL,
  "deliveryAddress" VARCHAR(500) NOT NULL,
  "deliveryLatitude" DOUBLE PRECISION NOT NULL,
  "deliveryLongitude" DOUBLE PRECISION NOT NULL,
  "distanceMeters" INTEGER NOT NULL,
  "deliveryFeeMinor" INTEGER NOT NULL,
  "deliveryOtpHash" VARCHAR(64),
  "deliveryOtpSentAt" TIMESTAMP(3),
  "deliveryVerifiedAt" TIMESTAMP(3),
  "deliveryProofAttempts" INTEGER NOT NULL DEFAULT 0,
  "assignedRiderId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PickupRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PickupRequest_displayNumber_key" ON "PickupRequest"("displayNumber");
CREATE UNIQUE INDEX "PickupRequest_paymentReference_key" ON "PickupRequest"("paymentReference");
CREATE INDEX "PickupRequest_customerId_createdAt_idx" ON "PickupRequest"("customerId", "createdAt");
CREATE INDEX "PickupRequest_status_createdAt_idx" ON "PickupRequest"("status", "createdAt");
CREATE INDEX "PickupRequest_assignedRiderId_status_idx" ON "PickupRequest"("assignedRiderId", "status");
ALTER TABLE "PickupRequest" ADD CONSTRAINT "PickupRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PickupRequest" ADD CONSTRAINT "PickupRequest_assignedRiderId_fkey" FOREIGN KEY ("assignedRiderId") REFERENCES "RiderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
