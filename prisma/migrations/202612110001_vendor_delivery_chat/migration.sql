ALTER TYPE "ChatSender" ADD VALUE 'VENDOR';
ALTER TABLE "Notification" ADD COLUMN "chatPartnerId" TEXT;

CREATE TYPE "ChatChannel" AS ENUM ('CUSTOMER_RIDER', 'VENDOR_RIDER');

ALTER TABLE "DeliveryChatMessage"
  ADD COLUMN "channel" "ChatChannel" NOT NULL DEFAULT 'CUSTOMER_RIDER';

CREATE INDEX "DeliveryChatMessage_deliveryId_channel_createdAt_id_idx"
  ON "DeliveryChatMessage"("deliveryId", "channel", "createdAt", "id");

CREATE TABLE "VendorChatMessage" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "sender" "ChatSender" NOT NULL,
  "clientMessageId" TEXT NOT NULL,
  "text" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorChatMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VendorChatMessage_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VendorChatMessage_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VendorChatMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VendorChatMessage_vendorId_customerId_senderId_clientMessageId_key"
  ON "VendorChatMessage"("vendorId", "customerId", "senderId", "clientMessageId");
CREATE INDEX "VendorChatMessage_vendorId_customerId_createdAt_id_idx"
  ON "VendorChatMessage"("vendorId", "customerId", "createdAt", "id");
