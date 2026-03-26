-- Backfill legacy SyncJob rows that were marked SUCCESS before categorization truly completed.
-- Safe target: rows with SUCCESS + categorization-enqueued + pending eligible uncategorized transactions.

BEGIN;

WITH pending AS (
  SELECT
    ut."userId",
    COUNT(*)::int AS remaining
  FROM "UnifiedTransactions" ut
  WHERE ut.category IS NULL
    AND ut."isInvestment" = false
    AND ut."sameHolder" = false
    AND ut."isBillPayment" = false
  GROUP BY ut."userId"
)
UPDATE "SyncJob" sj
SET
  status = 'ERROR',
  "progressPct" = 100,
  message = 'A categorização das transações falhou. Tente sincronizar novamente.',
  error = 'A categorização das transações falhou. Tente sincronizar novamente.',
  "finishedAt" = COALESCE(sj."finishedAt", NOW()),
  meta = COALESCE(sj.meta, '{}'::jsonb) || jsonb_build_object(
    'categorizationRetriesExhausted', true,
    'categorizationFailureReason', 'legacy_backfill_inconsistent_success',
    'categorizationFailedAt', NOW()::text,
    'categorizationRemainingAfterRetries', pending.remaining
  )
FROM pending
WHERE sj."userId" = pending."userId"
  AND sj.status = 'SUCCESS'
  AND sj.step = 'categorization-enqueued'
  AND pending.remaining > 0;

COMMIT;
