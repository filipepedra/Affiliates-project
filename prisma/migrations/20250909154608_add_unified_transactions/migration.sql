-- CreateTable
CREATE TABLE "public"."UnifiedTransactions" (
    "id" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "transactionName" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "transactionDate" TIMESTAMP(3) NOT NULL,
    "transactionDateTime" TIMESTAMP(3) NOT NULL,
    "creditDebitType" TEXT NOT NULL,
    "transactionType" TEXT,
    "paymentType" TEXT,
    "payeeMcc" INTEGER,
    "chargeNumber" INTEGER,
    "chargeIdentificator" INTEGER,
    "otherCreditsType" TEXT,
    "feeType" TEXT,
    "isInstallment" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT NOT NULL,
    "accountId" TEXT,
    "organizationName" TEXT,
    "monthYear" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "amountAbs" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "UnifiedTransactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UnifiedTransactions_userId_transactionDate_idx" ON "public"."UnifiedTransactions"("userId", "transactionDate");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_userId_monthYear_idx" ON "public"."UnifiedTransactions"("userId", "monthYear");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_amount_idx" ON "public"."UnifiedTransactions"("amount");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_payeeMcc_idx" ON "public"."UnifiedTransactions"("payeeMcc");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_paymentType_idx" ON "public"."UnifiedTransactions"("paymentType");

-- CreateIndex
CREATE INDEX "UnifiedTransactions_isInstallment_idx" ON "public"."UnifiedTransactions"("isInstallment");
