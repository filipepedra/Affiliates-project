-- Issue #608: canonicalize uncategorized labels to "Outros"
-- Idempotent backfill. Keep NULL category rows unchanged.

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
WHERE category IN ('__UNCATEGORIZED__', 'Sem categoria', 'Serviços');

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
  COALESCE(category, '__NULL__') AS category_bucket,
  COUNT(*)::bigint AS total_rows
FROM "TransactionCategory"
WHERE category IN ('Outros', '__UNCATEGORIZED__', 'Sem categoria', 'Serviços')
   OR category IS NULL
GROUP BY 1
ORDER BY 1;
