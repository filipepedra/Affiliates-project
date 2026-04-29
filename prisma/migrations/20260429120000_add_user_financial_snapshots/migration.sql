-- CreateEnum
CREATE TYPE "SnapshotGranularity" AS ENUM ('DAY', 'WEEK', 'MONTH', 'YEAR');

-- CreateTable
CREATE TABLE "user_financial_snapshots" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "granularity" "SnapshotGranularity" NOT NULL,
    "periodKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "totalIncomeCents" BIGINT NOT NULL DEFAULT 0,
    "totalExpensesCents" BIGINT NOT NULL DEFAULT 0,
    "netCashFlowCents" BIGINT NOT NULL DEFAULT 0,
    "transactionCount" INTEGER NOT NULL DEFAULT 0,
    "previousTotalExpensesCents" BIGINT,
    "expenseDeltaCents" BIGINT,
    "expenseDeltaPercent" DOUBLE PRECISION,
    "threeMonthAvgCents" BIGINT,
    "categoryBreakdown" JSONB NOT NULL,
    "accountBreakdown" JSONB NOT NULL,
    "futureInstallments" JSONB,
    "intraPeriodPattern" JSONB,
    "computedAt" TIMESTAMP(3) NOT NULL,
    "dataAsOf" TIMESTAMP(3) NOT NULL,
    "schemaVersion" TEXT NOT NULL DEFAULT '1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_financial_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_financial_snapshots_userId_granularity_periodKey_key" ON "user_financial_snapshots"("userId", "granularity", "periodKey");

-- CreateIndex
CREATE INDEX "user_financial_snapshots_userId_granularity_periodStart_idx" ON "user_financial_snapshots"("userId", "granularity", "periodStart");

-- CreateIndex
CREATE INDEX "user_financial_snapshots_userId_granularity_periodKey_idx" ON "user_financial_snapshots"("userId", "granularity", "periodKey");

-- AddForeignKey
ALTER TABLE "user_financial_snapshots" ADD CONSTRAINT "user_financial_snapshots_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
