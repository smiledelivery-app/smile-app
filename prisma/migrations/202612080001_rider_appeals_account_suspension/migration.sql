ALTER TABLE "User" ADD COLUMN "suspendedAt" TIMESTAMP(3), ADD COLUMN "suspensionReason" TEXT;

CREATE TABLE "RiderAppeal" (
  "id" TEXT NOT NULL,
  "riderId" TEXT NOT NULL,
  "message" VARCHAR(1000) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "adminNote" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RiderAppeal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RiderAppeal_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "RiderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RiderAppeal_status_createdAt_idx" ON "RiderAppeal"("status", "createdAt");
CREATE INDEX "RiderAppeal_riderId_status_idx" ON "RiderAppeal"("riderId", "status");
