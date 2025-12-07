-- Add lastTransactionCheck to accounts and credit cards
ALTER TABLE "Account" ADD COLUMN "lastTransactionCheck" TIMESTAMP(3);
ALTER TABLE "CreditCard" ADD COLUMN "lastTransactionCheck" TIMESTAMP(3);
