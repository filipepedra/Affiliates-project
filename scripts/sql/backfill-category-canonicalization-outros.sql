-- Issue #608: canonicalize uncategorized labels to "Outros"
-- Idempotent backfill.
-- Also migrates category = NULL to "Outros" when the row is eligible for
-- categorization (not investment, not same-holder, not bill-payment).
-- NULL remains valid for ineligible rows.

-- Verification (before)
SELECT
  COALESCE(category, '__NULL__') AS category_bucket,
  COUNT(*)::bigint AS total_rows
FROM "UnifiedTransactions"
WHERE category IN ('Outros', '__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR category IS NULL
GROUP BY 1
ORDER BY 1;

SELECT
  COUNT(*) FILTER (
    WHERE category IS NULL
      AND "isInvestment" = false
      AND "sameHolder" = false
      AND "isBillPayment" = false
  )::bigint AS eligible_null_rows,
  COUNT(*) FILTER (
    WHERE category IS NULL
      AND ("isInvestment" = true OR "sameHolder" = true OR "isBillPayment" = true)
  )::bigint AS ineligible_null_rows
FROM "UnifiedTransactions";

SELECT
  COALESCE(category, '__NULL__') AS category_bucket,
  COUNT(*)::bigint AS total_rows
FROM "TransactionCategory"
WHERE category IN ('Outros', '__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR category IS NULL
GROUP BY 1
ORDER BY 1;

-- Backfill UnifiedTransactions
UPDATE "UnifiedTransactions"
SET category = 'Outros'
WHERE category IN ('__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR (
     category IS NULL
     AND "isInvestment" = false
     AND "sameHolder" = false
     AND "isBillPayment" = false
   );

-- Backfill TransactionCategory cache
UPDATE "TransactionCategory"
SET category = 'Outros'
WHERE category IN ('__UNCATEGORIZED__', 'Sem categoria', 'Serviços');

-- Verification (after)
SELECT
  COALESCE(category, '__NULL__') AS category_bucket,
  COUNT(*)::bigint AS total_rows
FROM "UnifiedTransactions"
WHERE category IN ('Outros', '__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR category IS NULL
GROUP BY 1
ORDER BY 1;

SELECT
  COUNT(*) FILTER (
    WHERE category IS NULL
      AND "isInvestment" = false
      AND "sameHolder" = false
      AND "isBillPayment" = false
  )::bigint AS eligible_null_rows,
  COUNT(*) FILTER (
    WHERE category IS NULL
      AND ("isInvestment" = true OR "sameHolder" = true OR "isBillPayment" = true)
  )::bigint AS ineligible_null_rows
FROM "UnifiedTransactions";

SELECT
  COALESCE(category, '__NULL__') AS category_bucket,
  COUNT(*)::bigint AS total_rows
FROM "TransactionCategory"
WHERE category IN ('Outros', '__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR category IS NULL
GROUP BY 1
ORDER BY 1;
