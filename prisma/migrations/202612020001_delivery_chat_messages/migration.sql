CREATE TYPE "ChatSender" AS ENUM ('CUSTOMER', 'RIDER');

CREATE TABLE "DeliveryChatMessage" (
  "id" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "sender" "ChatSender" NOT NULL,
  "clientMessageId" TEXT NOT NULL,
  "text" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliveryChatMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DeliveryChatMessage_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DeliveryChatMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DeliveryChatMessage_deliveryId_senderId_clientMessageId_key"
  ON "DeliveryChatMessage"("deliveryId", "senderId", "clientMessageId");
CREATE INDEX "DeliveryChatMessage_deliveryId_createdAt_id_idx"
  ON "DeliveryChatMessage"("deliveryId", "createdAt", "id");
