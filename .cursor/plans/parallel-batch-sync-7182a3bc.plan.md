<!-- 7182a3bc-c580-4934-afce-cf9b42d6ad67 49a52c9d-4c65-47a4-a21f-e981f998b8c7 -->

# Parallel Batch Sync Implementation Plan

## Overview

Transform the sequential user sync loop into a parallelized batching system that processes 3 users simultaneously. This provides 3x performance improvement while safely managing the database connection pool (20 connections total, 12 used by batch, 8 margin).

## Configuration Changes

### 1. Configure Database Connection Pool

**File:** `.env` or `.env.local` (check which exists in the project root)

Add or update the `connection_limit` parameter to the `DATABASE_URL`:

```bash
DATABASE_URL="postgresql://existing-url?connection_limit=20"
```

**Important:** If the URL already has query parameters, use `&` instead of `?`:

```bash
# If URL ends with ?sslmode=require
DATABASE_URL="postgresql://...?sslmode=require&connection_limit=20"
```

## Code Implementation

### 2. Update syncUnifiedTransactionsForUsers Function

**File:** `src/lib/cron-sync.ts` (lines 479-535)

Replace the sequential `for...of` loop with Promise.allSettled batching:

**Key Changes:**

- Add `BATCH_SIZE = 3` constant with detailed comment explaining the calculation
- Add `totalBatches` calculation
- Replace `for (const userId of uniqueUserIds)` with `for (let i = 0; i < uniqueUserIds.length; i += BATCH_SIZE)`
- Create batch slices: `const batch = uniqueUserIds.slice(i, i + BATCH_SIZE)`
- Wrap user processing in `Promise.allSettled(batch.map(async (userId) => {...}))`
- Move try-catch inside the map function (errors handled by allSettled)
- Add batch progress logging: `Processing batch X/Y (N users: userId1, userId2...)`
- Add batch completion summary: `Batch X/Y completed: N succeeded, M failed`
- Add error logging for failed promises after allSettled
- Add final summary with enhanced formatting

**Implementation Details:**

- Keep the existing summary object structure (usersProcessed, totalTransactions, categorizationQueued)
- Preserve all existing console.log messages for individual users
- Add new batch-level logging
- Use `result.status === 'fulfilled'` and `result.status === 'rejected'` to handle allSettled results
- Continue processing all batches even if some users fail

### 3. Add Sentry Monitoring Integration

**File:** `src/lib/cron-sync.ts` (top of file and in syncUnifiedTransactionsForUsers)

**At the top of the file:**

- Add Sentry import: `import * as Sentry from "@sentry/nextjs";` (check existing Sentry usage pattern in `src/instrumentation.ts` first)

**At the start of syncUnifiedTransactionsForUsers (after early return check):**

- Add `const startTime = Date.now();`

**At the end of syncUnifiedTransactionsForUsers (before return statement):**

- Calculate duration: `const duration = Date.now() - startTime;`
- Add duration to console log: `Total sync duration: ${duration}ms (${(duration / 1000).toFixed(1)}s)`
- Add Sentry breadcrumb with all metrics:

```typescript
Sentry.addBreadcrumb({
  category: "sync",
  message: "Unified transactions sync completed",
  level: "info",
  data: {
    totalUsers: uniqueUserIds.length,
    usersProcessed: summary.usersProcessed,
    totalTransactions: summary.totalTransactions,
    categorizationQueued: summary.categorizationQueued,
    duration,
    durationSeconds: (duration / 1000).toFixed(1),
    batchSize: BATCH_SIZE,
  },
});
```

### 4. Add Documentation Comments

**File:** `src/lib/cron-sync.ts` (in syncUnifiedTransactionsForUsers)

Add comprehensive documentation above the function:

```typescript
/**
 * Synchronizes unified transactions for multiple users using parallel batch processing.
 *
 * Performance: Processes users in batches to balance speed and database load.
 * - BATCH_SIZE: 3 users processed simultaneously
 * - Each user uses ~4 database connections
 * - Total: 3 × 4 = 12 connections (pool size: 20, margin: 8)
 *
 * Error Handling: Uses Promise.allSettled to ensure one user's failure
 * doesn't block others. Failed syncs are logged but don't throw.
 *
 * @param userIds - Array of user IDs to sync transactions for
 * @returns Summary with counts of processed users, transactions, and queued categorizations
 */
```

Add inline comment explaining BATCH_SIZE constant:

```typescript
// BATCH_SIZE: Configured for connection_limit=20
// Calculation: 3 users × 4 connections/user = 12 connections used
// Leaves 8 connections for other operations (queries, categorization jobs, etc.)
const BATCH_SIZE = 3;
```

## Testing

### 5. Local Testing Steps

1.  Verify DATABASE_URL has `connection_limit=20`
2.  Start dev server: `npm run dev`
3.  Trigger sync via admin UI at `/admin/sync-all`
4.  Monitor console logs for:

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                - Batch progress messages
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                - Individual user sync results
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                - Batch completion summaries
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                - Final summary with duration

5.  Verify no "connection pool exhausted" or "too many connections" errors
6.  Check that all users are processed (usersProcessed count matches total users)

### 6. Production Considerations

- Monitor Sentry for sync breadcrumbs
- Check Vercel logs for timing (should complete within 60s maxDuration)
- If you have >30 users, consider increasing connection_limit to 25 and BATCH_SIZE to 5
- Performance baseline: 3x faster than sequential (50s → ~17s for 30 users)

### To-dos

- [ ] Add connection_limit=20 to DATABASE_URL in .env or .env.local file
- [ ] Refactor syncUnifiedTransactionsForUsers in src/lib/cron-sync.ts to use Promise.allSettled with BATCH_SIZE=3
- [ ] Add Sentry import and breadcrumb tracking with duration and metrics to syncUnifiedTransactionsForUsers
- [ ] Add comprehensive JSDoc function documentation and inline comments explaining BATCH_SIZE calculation
- [ ] Test locally with admin sync-all endpoint, verify batch processing and no connection pool errors
