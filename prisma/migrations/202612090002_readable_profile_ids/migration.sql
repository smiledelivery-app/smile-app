CREATE SEQUENCE IF NOT EXISTS customer_id_seq;
CREATE SEQUENCE IF NOT EXISTS vendor_id_seq;
CREATE SEQUENCE IF NOT EXISTS rider_id_seq;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "publicId" TEXT;
ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "publicId" TEXT;
ALTER TABLE "RiderProfile" ADD COLUMN IF NOT EXISTS "publicId" TEXT;

WITH ordered AS (
  SELECT "id", row_number() OVER (ORDER BY "id") AS seq FROM "User"
)
UPDATE "User" AS target SET "publicId" = 'customer_' || lpad(ordered.seq::text, 3, '0') FROM ordered WHERE target."id" = ordered."id";
WITH ordered AS (
  SELECT "id", row_number() OVER (ORDER BY "id") AS seq FROM "Vendor"
)
UPDATE "Vendor" AS target SET "publicId" = 'vendor_' || lpad(ordered.seq::text, 3, '0') FROM ordered WHERE target."id" = ordered."id";
WITH ordered AS (
  SELECT "id", row_number() OVER (ORDER BY "id") AS seq FROM "RiderProfile"
)
UPDATE "RiderProfile" AS target SET "publicId" = 'rider_' || lpad(ordered.seq::text, 4, '0') FROM ordered WHERE target."id" = ordered."id";

SELECT setval('customer_id_seq', GREATEST((SELECT count(*) FROM "User"), 1), (SELECT count(*) > 0 FROM "User"));
SELECT setval('vendor_id_seq', GREATEST((SELECT count(*) FROM "Vendor"), 1), (SELECT count(*) > 0 FROM "Vendor"));
SELECT setval('rider_id_seq', GREATEST((SELECT count(*) FROM "RiderProfile"), 1), (SELECT count(*) > 0 FROM "RiderProfile"));

ALTER TABLE "User" ALTER COLUMN "publicId" SET DEFAULT ('customer_' || lpad(nextval('customer_id_seq')::text, 3, '0'));
ALTER TABLE "Vendor" ALTER COLUMN "publicId" SET DEFAULT ('vendor_' || lpad(nextval('vendor_id_seq')::text, 3, '0'));
ALTER TABLE "RiderProfile" ALTER COLUMN "publicId" SET DEFAULT ('rider_' || lpad(nextval('rider_id_seq')::text, 4, '0'));
ALTER TABLE "User" ALTER COLUMN "publicId" SET NOT NULL;
ALTER TABLE "Vendor" ALTER COLUMN "publicId" SET NOT NULL;
ALTER TABLE "RiderProfile" ALTER COLUMN "publicId" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "User_publicId_key" ON "User"("publicId");
CREATE UNIQUE INDEX IF NOT EXISTS "Vendor_publicId_key" ON "Vendor"("publicId");
CREATE UNIQUE INDEX IF NOT EXISTS "RiderProfile_publicId_key" ON "RiderProfile"("publicId");
