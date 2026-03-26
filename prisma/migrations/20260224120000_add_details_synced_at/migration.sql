ALTER TABLE "Account"
ADD COLUMN "detailsSyncedAt" TIMESTAMP(3);

ALTER TABLE "CreditCard"
ADD COLUMN "detailsSyncedAt" TIMESTAMP(3);
