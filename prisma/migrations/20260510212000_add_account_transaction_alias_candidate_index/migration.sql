-- Speeds up Itaú account alias candidate lookups by account, timestamp window, and processing status.
CREATE INDEX CONCURRENTLY "Transaction_account_alias_candidates_idx"
ON "Transaction"("accountId", "transactionDateTime", "completedAuthorisedPaymentType");
