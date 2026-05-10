-- Scope credit-card provider identifiers per user/card while moving child ownership to CreditCard.id.

ALTER TABLE "CreditCardBill" ADD COLUMN "creditCardId" TEXT;
ALTER TABLE "CreditCardLimits" ADD COLUMN "creditCardId" TEXT;
ALTER TABLE "CreditCardTransaction" ADD COLUMN "creditCardId" TEXT;

UPDATE "CreditCardBill" bill
SET "creditCardId" = card."id"
FROM "CreditCard" card
WHERE bill."creditCardAccountId" = card."creditCardAccountId";

UPDATE "CreditCardLimits" limits
SET "creditCardId" = card."id"
FROM "CreditCard" card
WHERE limits."creditCardAccountId" = card."creditCardAccountId";

UPDATE "CreditCardTransaction" transaction
SET "creditCardId" = card."id"
FROM "CreditCard" card
WHERE transaction."creditCardAccountId" = card."creditCardAccountId"
  AND transaction."userId" = card."userId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "CreditCardBill" WHERE "creditCardId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot backfill CreditCardBill.creditCardId for all rows';
  END IF;

  IF EXISTS (SELECT 1 FROM "CreditCardLimits" WHERE "creditCardId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot backfill CreditCardLimits.creditCardId for all rows';
  END IF;

  IF EXISTS (SELECT 1 FROM "CreditCardTransaction" WHERE "creditCardId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot backfill CreditCardTransaction.creditCardId for all rows';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "PaymentMethod" method
    LEFT JOIN "CreditCard" card ON card."creditCardAccountId" = method."creditCardId"
    WHERE card."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot backfill PaymentMethod.creditCardId to internal CreditCard.id for all rows';
  END IF;
END $$;

ALTER TABLE "CreditCardBill" ALTER COLUMN "creditCardId" SET NOT NULL;
ALTER TABLE "CreditCardLimits" ALTER COLUMN "creditCardId" SET NOT NULL;
ALTER TABLE "CreditCardTransaction" ALTER COLUMN "creditCardId" SET NOT NULL;

ALTER TABLE "CreditCardBill" DROP CONSTRAINT "CreditCardBill_creditCardAccountId_fkey";
ALTER TABLE "CreditCardLimits" DROP CONSTRAINT "CreditCardLimits_creditCardAccountId_fkey";
ALTER TABLE "CreditCardTransaction" DROP CONSTRAINT "CreditCardTransaction_creditCardAccountId_fkey";
ALTER TABLE "PaymentMethod" DROP CONSTRAINT "PaymentMethod_creditCardId_fkey";

UPDATE "PaymentMethod" method
SET "creditCardId" = card."id"
FROM "CreditCard" card
WHERE method."creditCardId" = card."creditCardAccountId";

DROP INDEX "CreditCard_creditCardAccountId_key";
DROP INDEX "CreditCardBill_creditCardAccountId_billId_key";
DROP INDEX "CreditCardLimits_creditCardAccountId_identificationNumber_key";
DROP INDEX "CreditCardTransaction_transactionId_key";
DROP INDEX "CreditCardTransaction_userId_creditCardAccountId_providerDedupeKey_key";
DROP INDEX "PaymentMethod_creditCardId_identificationNumber_key";

CREATE UNIQUE INDEX "CreditCardBill_creditCardId_billId_key" ON "CreditCardBill"("creditCardId", "billId");
CREATE UNIQUE INDEX "CreditCardLimits_creditCardId_identificationNumber_key" ON "CreditCardLimits"("creditCardId", "identificationNumber");
CREATE UNIQUE INDEX "CreditCardTransaction_creditCardId_transactionId_key" ON "CreditCardTransaction"("creditCardId", "transactionId");
CREATE UNIQUE INDEX "CreditCardTransaction_creditCardId_providerDedupeKey_key" ON "CreditCardTransaction"("creditCardId", "providerDedupeKey");
CREATE UNIQUE INDEX "PaymentMethod_creditCardId_identificationNumber_key" ON "PaymentMethod"("creditCardId", "identificationNumber");

CREATE INDEX "CreditCardBill_creditCardAccountId_idx" ON "CreditCardBill"("creditCardAccountId");
CREATE INDEX "CreditCardLimits_creditCardAccountId_idx" ON "CreditCardLimits"("creditCardAccountId");
CREATE INDEX "CreditCardTransaction_creditCardId_idx" ON "CreditCardTransaction"("creditCardId");

ALTER TABLE "CreditCardBill" ADD CONSTRAINT "CreditCardBill_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditCardLimits" ADD CONSTRAINT "CreditCardLimits_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditCardTransaction" ADD CONSTRAINT "CreditCardTransaction_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
