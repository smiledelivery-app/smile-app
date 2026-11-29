CREATE TABLE "PendingPhoneLogin" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "providerPinId" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PendingPhoneLogin_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PendingPhoneLogin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PendingPhoneLogin_userId_key" ON "PendingPhoneLogin"("userId");
CREATE INDEX "PendingPhoneLogin_phone_idx" ON "PendingPhoneLogin"("phone");
CREATE INDEX "PendingPhoneLogin_expiresAt_idx" ON "PendingPhoneLogin"("expiresAt");
