CREATE TABLE "ManualTransaction" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "userId" TEXT NOT NULL,
    "creditDebitType" "TransactionCreditDebitType" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "transactionDateTime" TIMESTAMP(3) NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "ManualTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ManualTransaction_userId_idx" ON "ManualTransaction"("userId");
CREATE INDEX "ManualTransaction_deletedAt_idx" ON "ManualTransaction"("deletedAt");
CREATE INDEX "ManualTransaction_userId_transactionDateTime_idx" ON "ManualTransaction"("userId", "transactionDateTime" DESC);

ALTER TABLE "ManualTransaction"
ADD CONSTRAINT "ManualTransaction_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
