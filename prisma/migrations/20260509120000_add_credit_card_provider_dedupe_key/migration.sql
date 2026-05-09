ALTER TABLE "CreditCardTransaction"
ADD COLUMN "providerDedupeKey" TEXT,
ADD COLUMN "providerTransactionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "CreditCardTransaction_userId_creditCardAccountId_providerDedupeKey_key"
ON "CreditCardTransaction"("userId", "creditCardAccountId", "providerDedupeKey");
