-- Rename lastTransactionCheck to lastTransactionSync on Account and CreditCard
ALTER TABLE "Account" RENAME COLUMN "lastTransactionCheck" TO "lastTransactionSync";
ALTER TABLE "CreditCard" RENAME COLUMN "lastTransactionCheck" TO "lastTransactionSync";
