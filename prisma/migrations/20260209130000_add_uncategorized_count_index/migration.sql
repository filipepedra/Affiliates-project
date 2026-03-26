CREATE INDEX "UnifiedTransactions_userId_category_isInvestment_sameHolder_isBillPayment_idx"
ON "UnifiedTransactions"("userId", "category", "isInvestment", "sameHolder", "isBillPayment");
