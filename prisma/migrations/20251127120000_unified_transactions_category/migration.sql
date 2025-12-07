-- Ensure the unified transactions table explicitly tracks the category column and index that already exist in the database
ALTER TABLE "UnifiedTransactions" ADD COLUMN IF NOT EXISTS "category" TEXT;

CREATE INDEX IF NOT EXISTS "UnifiedTransactions_category_idx"
  ON "UnifiedTransactions" ("category");
