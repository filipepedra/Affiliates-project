-- Scope Open Finance external identifiers to their owning card/account.
-- Public external IDs remain stored, but bill relations now use CreditCardBill.id.

ALTER TABLE "CreditCardBillFinanceCharge" ADD COLUMN "creditCardBillId" TEXT;
ALTER TABLE "CreditCardBillPayment" ADD COLUMN "creditCardBillId" TEXT;
ALTER TABLE "CreditCardTransaction" ADD COLUMN "creditCardBillId" TEXT;

UPDATE "CreditCardBillFinanceCharge" charge
SET "creditCardBillId" = bill."id"
FROM "CreditCardBill" bill
WHERE charge."billId" = bill."billId";

UPDATE "CreditCardBillPayment" payment
SET "creditCardBillId" = bill."id"
FROM "CreditCardBill" bill
WHERE payment."billId" = bill."billId";

UPDATE "CreditCardTransaction" transaction
SET "creditCardBillId" = bill."id"
FROM "CreditCardBill" bill
WHERE transaction."billId" = bill."billId"
  AND transaction."creditCardAccountId" = bill."creditCardAccountId";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "CreditCardBillFinanceCharge"
    WHERE "creditCardBillId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot backfill CreditCardBillFinanceCharge.creditCardBillId for all rows';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "CreditCardBillPayment"
    WHERE "creditCardBillId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot backfill CreditCardBillPayment.creditCardBillId for all rows';
  END IF;
END $$;

ALTER TABLE "CreditCardBillFinanceCharge" ALTER COLUMN "creditCardBillId" SET NOT NULL;
ALTER TABLE "CreditCardBillPayment" ALTER COLUMN "creditCardBillId" SET NOT NULL;

ALTER TABLE "CreditCardBillFinanceCharge" DROP CONSTRAINT "CreditCardBillFinanceCharge_billId_fkey";
ALTER TABLE "CreditCardBillPayment" DROP CONSTRAINT "CreditCardBillPayment_billId_fkey";
ALTER TABLE "CreditCardTransaction" DROP CONSTRAINT "CreditCardTransaction_billId_fkey";

DROP INDEX "CreditCardBill_billId_key";
DROP INDEX "CreditCardLimits_identificationNumber_key";
DROP INDEX "PaymentMethod_identificationNumber_key";

CREATE UNIQUE INDEX "CreditCardBill_creditCardAccountId_billId_key" ON "CreditCardBill"("creditCardAccountId", "billId");
CREATE UNIQUE INDEX "CreditCardLimits_creditCardAccountId_identificationNumber_key" ON "CreditCardLimits"("creditCardAccountId", "identificationNumber");
CREATE UNIQUE INDEX "PaymentMethod_creditCardId_identificationNumber_key" ON "PaymentMethod"("creditCardId", "identificationNumber");

CREATE INDEX "CreditCardBillFinanceCharge_creditCardBillId_idx" ON "CreditCardBillFinanceCharge"("creditCardBillId");
CREATE INDEX "CreditCardBillPayment_creditCardBillId_idx" ON "CreditCardBillPayment"("creditCardBillId");
CREATE INDEX "CreditCardTransaction_creditCardBillId_idx" ON "CreditCardTransaction"("creditCardBillId");

ALTER TABLE "CreditCardBillFinanceCharge" ADD CONSTRAINT "CreditCardBillFinanceCharge_creditCardBillId_fkey" FOREIGN KEY ("creditCardBillId") REFERENCES "CreditCardBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditCardBillPayment" ADD CONSTRAINT "CreditCardBillPayment_creditCardBillId_fkey" FOREIGN KEY ("creditCardBillId") REFERENCES "CreditCardBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditCardTransaction" ADD CONSTRAINT "CreditCardTransaction_creditCardBillId_fkey" FOREIGN KEY ("creditCardBillId") REFERENCES "CreditCardBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
