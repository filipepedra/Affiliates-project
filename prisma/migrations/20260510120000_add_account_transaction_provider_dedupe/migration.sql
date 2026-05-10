ALTER TABLE "Transaction"
ADD COLUMN "providerDedupeKey" TEXT,
ADD COLUMN "providerTransactionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "Transaction_accountId_providerDedupeKey_key"
ON "Transaction"("accountId", "providerDedupeKey");
