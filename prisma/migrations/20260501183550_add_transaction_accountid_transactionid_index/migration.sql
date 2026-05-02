CREATE INDEX IF NOT EXISTS "Transaction_accountId_transactionId_idx"
  ON "Transaction" ("accountId", "transactionId");
