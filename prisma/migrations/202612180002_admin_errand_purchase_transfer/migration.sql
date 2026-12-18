CREATE TYPE "ErrandPurchaseStatus" AS ENUM ('RESERVED', 'ISSUED', 'SETTLED', 'REFUNDED', 'RECOVERY_REQUIRED');

CREATE TABLE "ErrandPurchaseTransfer" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "riderId" TEXT,
  "amountMinor" INTEGER NOT NULL,
  "status" "ErrandPurchaseStatus" NOT NULL DEFAULT 'RESERVED',
  "issuedAt" TIMESTAMP(3),
  "settledAt" TIMESTAMP(3),
  "recoveredAt" TIMESTAMP(3),
  "recoveryNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ErrandPurchaseTransfer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ErrandPurchaseTransfer_orderId_key" ON "ErrandPurchaseTransfer"("orderId");
CREATE INDEX "ErrandPurchaseTransfer_riderId_status_createdAt_idx" ON "ErrandPurchaseTransfer"("riderId", "status", "createdAt");
ALTER TABLE "ErrandPurchaseTransfer" ADD CONSTRAINT "ErrandPurchaseTransfer_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ErrandPurchaseTransfer" ADD CONSTRAINT "ErrandPurchaseTransfer_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "RiderProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
