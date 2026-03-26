-- CreateTable
CREATE TABLE "SplitSettlement" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "unifiedTransactionId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "payerUserId" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SplitSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SplitSettlement_unifiedTransactionId_key" ON "SplitSettlement"("unifiedTransactionId");

-- CreateIndex
CREATE INDEX "SplitSettlement_groupId_idx" ON "SplitSettlement"("groupId");

-- CreateIndex
CREATE INDEX "SplitSettlement_createdByUserId_idx" ON "SplitSettlement"("createdByUserId");

-- CreateIndex
CREATE INDEX "SplitSettlement_payerUserId_idx" ON "SplitSettlement"("payerUserId");

-- CreateIndex
CREATE INDEX "SplitSettlement_recipientUserId_idx" ON "SplitSettlement"("recipientUserId");

-- AddForeignKey
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SplitGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_unifiedTransactionId_fkey" FOREIGN KEY ("unifiedTransactionId") REFERENCES "UnifiedTransactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_payerUserId_fkey" FOREIGN KEY ("payerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
