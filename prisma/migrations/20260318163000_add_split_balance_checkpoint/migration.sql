-- CreateTable
CREATE TABLE "SplitBalanceCheckpoint" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SplitBalanceCheckpoint_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "SplitBalanceCheckpoint" ADD CONSTRAINT "SplitBalanceCheckpoint_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SplitGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "SplitBalanceCheckpoint_groupId_createdAt_idx" ON "SplitBalanceCheckpoint"("groupId", "createdAt" DESC);
