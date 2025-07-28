-- CreateEnum
CREATE TYPE "AccessLevel" AS ENUM ('USER', 'ADMIN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accessLevel" "AccessLevel" NOT NULL DEFAULT 'USER';

-- CreateIndex
CREATE INDEX "CreditCardTransaction_userId_transactionDateTime_idx" ON "CreditCardTransaction"("userId", "transactionDateTime");

-- CreateIndex
CREATE INDEX "Transaction_userId_transactionDateTime_idx" ON "Transaction"("userId", "transactionDateTime");
