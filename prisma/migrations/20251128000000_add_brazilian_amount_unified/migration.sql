-- Add brazilianAmount column to UnifiedTransactions so we can track the converted BRL value.
ALTER TABLE "UnifiedTransactions"
ADD COLUMN IF NOT EXISTS "brazilianAmount" double precision;
