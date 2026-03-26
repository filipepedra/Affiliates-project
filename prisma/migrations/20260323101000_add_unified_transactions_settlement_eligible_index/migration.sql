-- Improve settlement eligibility candidate query performance.
-- This supports filters on (userId, creditDebitType, isInstallment, isBillPayment, isInvestment)
-- with ordering on transactionDateTime DESC.
CREATE INDEX "UnifiedTransactions_userId_creditDebitType_isInstallment_isBillPayment_isInvestment_transactionDateTime_idx"
ON "UnifiedTransactions"(
  "userId",
  "creditDebitType",
  "isInstallment",
  "isBillPayment",
  "isInvestment",
  "transactionDateTime" DESC
);
