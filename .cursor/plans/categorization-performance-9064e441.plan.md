<!-- 9064e441-7acb-47fe-99db-13fc94691895 bb7f018f-9805-4ab1-9c24-04c669c3df87 -->

# Categorization Performance Optimization Plan

## Overview

Optimize transaction categorization to be 6-9x faster by implementing batch database operations, increasing parallelism, and enabling concurrent Inngest jobs, while respecting the 20-connection pool limit.

## Implementation Phases

### Phase 1: Batch Database Operations (Reduces Connection Usage)

These optimizations REDUCE connection usage, freeing up capacity for later parallelism increases.

#### 1.1 Cache Lookup in Batch

**File:** `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`

Modify `categorizeTransactionsBatch()` function (starting at line 229):

- Before the main processing loop, fetch ALL cache entries in a single query
- Create a Map for O(1) lookups: `Map<string, string>` with key format `transactionName|sourceType|creditDebitType`
- Modify `categorizeTransaction()` to accept optional `cacheMap` parameter
- When `cacheMap` is provided, skip individual `getCachedCategory()` calls and use the map instead
- Keep backward compatibility: if no `cacheMap`, fall back to individual queries

**Impact:** 50 individual queries → 1 batch query (frees ~4 connections)

#### 1.2 Batch Save to Cache

**File:** `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`

Modify `categorizeTransactionsBatch()` function:

- Create array `newCacheEntries` to accumulate new categories during processing
- Modify `categorizeTransaction()` to return the category instead of saving immediately
- Check if category is new (not in `cacheMap`) and add to `newCacheEntries`
- After processing all transactions, use single `prisma.transactionCategory.createMany()` with `skipDuplicates: true`

**Impact:** N individual upserts → 1 createMany (frees ~2 connections)

#### 1.3 Batch Updates to UnifiedTransactions

**File:** `src/inngest/functions/categorize-transactions.ts`

Replace the update loop (lines 68-99) in `categorize-chunk` step:

- Group transactions by category: `Map<string, string[]>` (category → transactionIds)
- Use `prisma.unifiedTransactions.updateMany()` with `transactionId: { in: ids }` for each category
- Process 3 categories in parallel (limit to avoid connection spike)
- Remove `CONCURRENT_UPDATE_LIMIT` constant (no longer needed)

**Impact:** 50 individual updates → 5-10 batch updates (frees ~5 connections)

#### 1.4 Remove Unnecessary COUNT Query

**File:** `src/inngest/functions/categorize-transactions.ts`

Replace `prisma.unifiedTransactions.count()` (lines 111-119):

- Use `findMany()` with `take: 1` to check if any uncategorized remain
- Return `hasMore: remaining.length > 0`
- Set `remainingCount: -1` (unknown, not needed for logic)

**Impact:** Eliminates 1 query per chunk (~10ms saved)

**Phase 1 Result:** Each job uses ~4-6 connections (down from ~15)

---

### Phase 2: Increase Parallelism Within Jobs

With freed connections, safely increase parallelism.

#### 2.1 Increase CONCURRENT_LIMIT

**File:** `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`

Change line 235:

```typescript
const CONCURRENT_LIMIT = 20; // Was 10
```

Update comment to reflect new calculation with batch operations.

**Impact:** 2x faster processing within each job

**New connection usage per job:** ~10 connections

---

### Phase 3: Enable Inngest Job Concurrency

#### 3.1 Add Concurrency Configuration

**File:** `src/inngest/functions/categorize-transactions.ts`

Modify `createFunction()` config (lines 5-10):

Add `concurrency` field:

```typescript
{
  id: "categorize-uncategorized-transactions",
  name: "Categorize Uncategorized Transactions",
  retries: 3,
  concurrency: {
    limit: 2, // Process 2 users simultaneously
  },
}
```

**Impact:** 2x speedup from parallel job execution

**Total connection usage:** 2 jobs × 10 connections = 20 (at pool limit)

---

### Phase 4: Parallelize Job Enqueueing

#### 4.1 Use Promise.allSettled for Inngest Sends

**File:** `src/lib/cron-sync.ts`

Replace the sequential loop (lines 639-673) with Promise.allSettled:

- Map `uniqueUserIds` to array of promises
- Each promise handles:
  - Getting counts from maps
  - Updating summary (note: potential race condition, but acceptable for counters)
  - Sending Inngest event if needed
- Use `Promise.allSettled()` to execute all in parallel
- Process results to count successful enqueues

**Impact:** Minor speedup (100 users: 5s → 1s), but simplifies code

---

## Expected Performance Improvement

| Metric | Before | After | Improvement |

|--------|--------|-------|-------------|

| Connections per job | ~15 | ~10 | -33% |

| Jobs running concurrently | 1 | 2 | 2x |

| Transactions processed simultaneously per job | 10 | 20 | 2x |

| Overall speedup | 1x | 6-9x | 6-9x faster |

| Time for 100 users (200 tx each) | ~50 min | ~6-8 min | 83-88% reduction |

## Rollout Strategy

1. Deploy Phase 1 first - test for 2-3 days, verify connection usage DECREASES
2. Deploy Phase 2 - monitor for connection errors, roll back if issues
3. Deploy Phase 3 - most impactful but riskiest, monitor closely
4. Deploy Phase 4 - low risk, can deploy anytime

## Monitoring Checklist

- Database connection pool usage (should stay ≤20)
- Inngest dashboard for job execution times and failures
- Error logs for "too many connections" or LLM rate limits
- Categorization completion times in production

### To-dos

- [ ] Implement batch cache lookup in categorizeTransactionsBatch
- [ ] Implement batch save to cache (createMany instead of individual upserts)
- [ ] Implement batch updates in Inngest (group by category, updateMany)
- [ ] Replace count query with findMany take:1 in Inngest
- [ ] Increase CONCURRENT_LIMIT from 10 to 20
- [ ] Add concurrency limit:2 to Inngest function config
- [ ] Use Promise.allSettled for parallel Inngest job enqueueing
