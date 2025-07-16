-- DropForeignKey
ALTER TABLE "CreditCard" DROP CONSTRAINT "CreditCard_consentId_fkey";

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;
