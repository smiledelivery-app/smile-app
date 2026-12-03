ALTER TABLE "Notification"
ADD COLUMN "role" "Role";

ALTER TABLE "PushDevice"
ADD COLUMN "role" "Role";

DROP INDEX "Notification_userId_createdAt_idx";
DROP INDEX "Notification_userId_readAt_idx";
CREATE INDEX "Notification_userId_role_createdAt_idx" ON "Notification"("userId", "role", "createdAt");
CREATE INDEX "Notification_userId_role_readAt_idx" ON "Notification"("userId", "role", "readAt");
DROP INDEX "PushDevice_userId_idx";
CREATE INDEX "PushDevice_userId_role_idx" ON "PushDevice"("userId", "role");

ALTER TABLE "Vendor"
ADD COLUMN "ownerName" TEXT NOT NULL DEFAULT '';

UPDATE "Vendor" AS vendor
SET "ownerName" = owner.name
FROM "User" AS owner
WHERE owner.id = vendor."ownerId";

ALTER TABLE "Wallet"
ADD COLUMN "role" "Role" NOT NULL DEFAULT 'CUSTOMER';

CREATE TEMP TABLE "_WalletBalanceBeforeRoleSplit" AS
SELECT "userId", "balanceMinor"
FROM "Wallet";

DROP INDEX "Wallet_userId_key";
CREATE UNIQUE INDEX "Wallet_userId_role_key" ON "Wallet"("userId", "role");
CREATE INDEX "Wallet_userId_idx" ON "Wallet"("userId");

INSERT INTO "Wallet" ("id", "userId", "role", "createdAt", "updatedAt")
SELECT 'role-' || md5(user_record.id || ':VENDOR'), user_record.id, 'VENDOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" AS user_record
WHERE user_record.roles @> ARRAY['VENDOR']::"Role"[]
ON CONFLICT ("userId", "role") DO NOTHING;

INSERT INTO "Wallet" ("id", "userId", "role", "createdAt", "updatedAt")
SELECT 'role-' || md5(user_record.id || ':RIDER'), user_record.id, 'RIDER', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" AS user_record
WHERE user_record.roles @> ARRAY['RIDER']::"Role"[]
ON CONFLICT ("userId", "role") DO NOTHING;

UPDATE "WalletTransaction" AS wt
SET "walletId" = role_wallet.id
FROM "Wallet" AS current_wallet
JOIN "Wallet" AS role_wallet
  ON role_wallet."userId" = current_wallet."userId"
WHERE wt."walletId" = current_wallet.id
  AND (
    (wt.type = 'ORDER_EARNING' AND role_wallet.role = 'VENDOR')
    OR (wt.type = 'DELIVERY_EARNING' AND role_wallet.role = 'RIDER')
    OR (wt.type = 'WITHDRAWAL' AND wt.reference LIKE 'swv\_%' ESCAPE '\' AND role_wallet.role = 'VENDOR')
    OR (wt.type = 'WITHDRAWAL' AND wt.reference LIKE 'swd\_%' ESCAPE '\' AND role_wallet.role = 'RIDER')
  );

UPDATE "WalletTransaction" AS reversal
SET "walletId" = original."walletId"
FROM "WalletTransaction" AS original
WHERE reversal.type = 'WITHDRAWAL_REVERSAL'
  AND reversal.metadata->>'withdrawalReference' = original.reference;

WITH role_balances AS (
  SELECT wallet.id, wallet."userId", wallet.role, COALESCE(SUM(
    CASE WHEN wt.direction = 'CREDIT' THEN wt."amountMinor" ELSE -wt."amountMinor" END
  ), 0)::integer AS ledger_balance
  FROM "Wallet" AS wallet
  LEFT JOIN "WalletTransaction" AS wt ON wt."walletId" = wallet.id
  GROUP BY wallet.id
), all_ledger_balances AS (
  SELECT wallet."userId", COALESCE(SUM(role_balances.ledger_balance),0)::integer AS total
  FROM "Wallet" AS wallet
  JOIN role_balances ON role_balances.id = wallet.id
  GROUP BY wallet."userId"
)
UPDATE "Wallet" AS wallet
SET "balanceMinor" = CASE
  WHEN wallet.role = 'CUSTOMER' THEN COALESCE(before_split."balanceMinor",0) - COALESCE(all_ledger_balances.total,0) + role_balances.ledger_balance
  ELSE role_balances.ledger_balance
END
FROM role_balances
LEFT JOIN "_WalletBalanceBeforeRoleSplit" AS before_split ON before_split."userId" = role_balances."userId"
LEFT JOIN all_ledger_balances ON all_ledger_balances."userId" = role_balances."userId"
WHERE wallet.id = role_balances.id;

WITH running_balances AS (
  SELECT transaction.id,
    CASE WHEN wallet.role = 'CUSTOMER'
      THEN COALESCE(before_split."balanceMinor",0) - COALESCE(all_ledger_balances.total,0)
      ELSE 0
    END
    + SUM(CASE WHEN transaction.direction = 'CREDIT' THEN transaction."amountMinor" ELSE -transaction."amountMinor" END)
      OVER (PARTITION BY transaction."walletId" ORDER BY transaction."createdAt", transaction.id)::integer AS balance
  FROM "WalletTransaction" AS transaction
  JOIN "Wallet" AS wallet ON wallet.id = transaction."walletId"
  LEFT JOIN "_WalletBalanceBeforeRoleSplit" AS before_split ON before_split."userId" = wallet."userId"
  LEFT JOIN (
    SELECT wallet."userId", SUM(CASE WHEN transaction.direction = 'CREDIT' THEN transaction."amountMinor" ELSE -transaction."amountMinor" END)::integer AS total
    FROM "WalletTransaction" AS transaction
    JOIN "Wallet" AS wallet ON wallet.id = transaction."walletId"
    GROUP BY wallet."userId"
  ) AS all_ledger_balances ON all_ledger_balances."userId" = wallet."userId"
)
UPDATE "WalletTransaction" AS transaction
SET "balanceAfter" = running_balances.balance
FROM running_balances
WHERE transaction.id = running_balances.id;

UPDATE "Wallet" AS role_wallet
SET "payoutAccountLast4" = customer_wallet."payoutAccountLast4",
    "payoutAccountName" = customer_wallet."payoutAccountName",
    "payoutBankName" = customer_wallet."payoutBankName",
    "payoutBankCode" = customer_wallet."payoutBankCode",
    "payoutRecipientCode" = customer_wallet."payoutRecipientCode",
    "payoutStatus" = customer_wallet."payoutStatus"
FROM "Wallet" AS customer_wallet
WHERE role_wallet."userId" = customer_wallet."userId"
  AND customer_wallet.role = 'CUSTOMER'
  AND role_wallet.role IN ('VENDOR', 'RIDER');

UPDATE "Wallet" AS customer_wallet
SET "payoutAccountLast4" = NULL,
    "payoutAccountName" = NULL,
    "payoutBankName" = NULL,
    "payoutBankCode" = NULL,
    "payoutRecipientCode" = NULL,
    "payoutStatus" = 'NOT_SET'
WHERE customer_wallet.role = 'CUSTOMER';

UPDATE "Notification"
SET role = 'RIDER'
WHERE type = 'RIDER_OFFER';

UPDATE "Notification"
SET role = CASE
  WHEN title = 'New message from your customer' THEN 'RIDER'::"Role"
  WHEN title = 'New message from your rider' THEN 'CUSTOMER'::"Role"
  ELSE NULL
END
WHERE type = 'CHAT_MESSAGE';

UPDATE "Notification"
SET role = 'CUSTOMER'
WHERE type = 'WALLET_CREDITED';

UPDATE "Notification" AS notification
SET role = CASE
  WHEN notification.title = 'New delivery assigned' THEN 'RIDER'::"Role"
  WHEN notification.title = 'Rider coming to pick up' OR notification.title = 'New customer order' THEN 'VENDOR'::"Role"
  WHEN notification.title = 'Order cancelled'
    AND notification.body LIKE '%was cancelled.%'
    AND order_record."vendorId" IS NOT NULL
    AND vendor."ownerId" = notification."userId" THEN 'VENDOR'::"Role"
  WHEN order_record."customerId" = notification."userId" THEN 'CUSTOMER'::"Role"
  WHEN vendor."ownerId" = notification."userId" THEN 'VENDOR'::"Role"
  WHEN rider_user.id = notification."userId" THEN 'RIDER'::"Role"
  ELSE NULL
END
FROM "Order" AS order_record
JOIN "Vendor" AS vendor ON vendor.id = order_record."vendorId"
LEFT JOIN "Delivery" AS delivery ON delivery."orderId" = order_record.id
LEFT JOIN "RiderProfile" AS rider ON rider.id = delivery."assignedRiderId"
LEFT JOIN "User" AS rider_user ON rider_user.id = rider."userId"
WHERE notification."orderId" = order_record.id
  AND notification.type LIKE 'ORDER\_%' ESCAPE '\';

UPDATE "Notification" AS notification
SET role = CASE
  WHEN customer.role_count = 1 AND customer.has_customer THEN 'CUSTOMER'::"Role"
  WHEN customer.role_count = 1 AND customer.has_vendor THEN 'VENDOR'::"Role"
  WHEN customer.role_count = 1 AND customer.has_rider THEN 'RIDER'::"Role"
  ELSE NULL
END
FROM (
  SELECT user_record.id,
    (user_record.roles && ARRAY['CUSTOMER','VENDOR','RIDER']::"Role"[]) AS has_platform_role,
    (SELECT COUNT(*) FROM unnest(user_record.roles) AS user_role WHERE user_role IN ('CUSTOMER','VENDOR','RIDER')) AS role_count,
    user_record.roles @> ARRAY['CUSTOMER']::"Role"[] AS has_customer,
    user_record.roles @> ARRAY['VENDOR']::"Role"[] AS has_vendor,
    user_record.roles @> ARRAY['RIDER']::"Role"[] AS has_rider
  FROM "User" AS user_record
) AS customer
WHERE notification."userId" = customer.id
  AND notification.type = 'ADMIN_BROADCAST'
  AND customer.has_platform_role;

UPDATE "Notification"
SET "eventKey" = "eventKey" || ':' || role::text
WHERE role IS NOT NULL
  AND "eventKey" IS NOT NULL
  AND (type LIKE 'ORDER\_%' ESCAPE '\' OR type = 'ADMIN_BROADCAST');
