# SyncJob State and Progress

## Overview

This document explains how SyncJob state fields should be interpreted across the Open Finance sync flow.  
It centralizes SyncJob columns and sync mode evolution (`AUTO`, `INCREMENTAL`, `FULL`).  
For cursor semantics (`lastTransactionSync`, `lastTransactionUpdate`), use [`./sync-open-finance-data.md`](./sync-open-finance-data.md).  
Use this as the canonical reference for job-state semantics when implementing backend sync behavior or frontend progress consumption.

## Diagram

```mermaid
flowchart LR
  A["Sync starts"] --> B["mode=AUTO"]
  B --> C["Transaction stages run"]
  C --> D["Observed mode computed"]
  D --> E["INCREMENTAL or FULL"]
  C --> F["SyncJob fields updated"]
  F --> G["status/step/progress/meta timestamps"]
```

## SyncJob: variables and database columns

SyncJob is the entity that controls the sync execution. Key fields:

- `id`: job identifier.
- `userId`: target user.
- `status`: `PENDING`, `RUNNING`, `SUCCESS`, `ERROR` (or `CANCELED`).
- `step`: current pipeline stage (string).
- `progressPct`: percentage displayed in the frontend.
- `mode`: `AUTO`, `INCREMENTAL`, or `FULL`.
- `trigger`: `CLIENT`, `CRON`, or `SCRIPT`.
- `dedupeKey`: unique key (`userId:sync`) to prevent concurrent jobs.
- `message`: status message (e.g. "Sync started").
- `error`: fatal error message.
- `meta`: json with per-stage info (e.g., counters, fallbacks, stepErrors).
- `startedAt` / `finishedAt`: start/end timestamps.
- `createdAt` / `updatedAt`: Prisma audit fields.

### `meta.syncFailureReason` contract

- `meta.syncFailureReason` is the machine-readable terminal failure reason for non-categorization terminal errors that still use `status=ERROR`.
- Public API compatibility note:
  - `meta.syncFailureReason` remains exposed for backward compatibility.
  - `meta.failureCode` is the preferred public-safe code for client handling.
- Current value:
  - `AUTHORISED_CONSENT_WITH_ZERO_RESOURCES`: run had at least one authorized consent, but no usable account/card resources and empty account/card worksets.
- Current public-safe code:
  - `AUTHORIZED_CONSENT_ZERO_RESOURCES`: maps from `AUTHORISED_CONSENT_WITH_ZERO_RESOURCES`.
- Finalization treats either `meta.degradedAuthorisedZeroResourcesDetected === true` or `meta.syncFailureReason === "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES"` as sufficient to terminalize the job as `ERROR`.
- For this reason, finalization keeps `progressPct=100`, sets terminal `status=ERROR`, and stores a Portuguese reconnect guidance message in both `message` and `error`.
- Public `/api/open-finance/sync/[jobId]` exposes safe reason fields (`failureCode`, `syncFailureReason`, and non-sensitive degraded counters/timestamps), but keeps internal-only fields such as `degradedAuthorisedZeroResourcesDetected` and consent ID samples out of the API payload.

### Categorization terminal failure metadata

- Categorization terminal failures are represented by `meta.categorizationFailureReason`.
- Current categorization reasons:
  - `retries_exhausted`: controlled chunk retry budget ended with pending uncategorized transactions.
  - `fanout_pagination_cap_reached`: fanout pagination limit was reached before queueing all pending work.
  - `chunk_worker_failed`: an unexpected chunk-worker exception escaped orchestration; the worker finalizes `SyncJob` as `ERROR` defensively before rethrowing.
- The categorization flow contract is that retryable LLM failures should move through controlled retries (`remainingIds`) and must not leave the job indefinitely in `RUNNING`.
- Replay-safe recovery policy for `chunk_worker_failed`:
  - Recovery `step.run(...)` IDs are stable and versioned (`chunk-worker-recovery/count-remaining/v1`, `chunk-worker-recovery/finalize-error/v1`).
  - Count recovery falls back to `remainingCount=-1` when counting fails or returns a non-numeric value, and emits warning telemetry on failures.
  - Finalization failures emit warning telemetry, but the original chunk-worker error remains the rethrown fatal signal.

## Job mode (AUTO/INCREMENTAL/FULL)

- The SyncJob starts in `AUTO`.
- During the pipeline, if any transaction stage uses full/fallback_full, the observed mode becomes `FULL`.
- Otherwise it stays `INCREMENTAL`.

## Related docs

See [`./sync-open-finance-data.md`](./sync-open-finance-data.md) for the complete Open Finance sync pipeline sequence, step responsibilities, and failure behavior.

See [`../frontend/sync-open-finance-progress-bar.md`](../frontend/sync-open-finance-progress-bar.md) for how backend `step/status/progressPct` are projected and rendered in the frontend progress bar.
