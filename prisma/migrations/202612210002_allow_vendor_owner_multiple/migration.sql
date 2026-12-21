DROP INDEX IF EXISTS "Vendor_ownerId_key";
CREATE INDEX IF NOT EXISTS "Vendor_ownerId_idx" ON "Vendor"("ownerId");
