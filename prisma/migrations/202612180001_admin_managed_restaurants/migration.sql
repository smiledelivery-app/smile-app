CREATE TYPE "VendorFulfillmentMode" AS ENUM ('STANDARD', 'ADMIN_ERRAND');

ALTER TABLE "Vendor"
ADD COLUMN "fulfillmentMode" "VendorFulfillmentMode" NOT NULL DEFAULT 'STANDARD';

CREATE INDEX "Vendor_fulfillmentMode_status_isOpen_idx"
ON "Vendor"("fulfillmentMode", "status", "isOpen");
