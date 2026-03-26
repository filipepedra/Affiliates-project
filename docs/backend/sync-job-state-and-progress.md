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

## Job mode (AUTO/INCREMENTAL/FULL)

- The SyncJob starts in `AUTO`.
- During the pipeline, if any transaction stage uses full/fallback_full, the observed mode becomes `FULL`.
- Otherwise it stays `INCREMENTAL`.

## Related docs

See [`./sync-open-finance-data.md`](./sync-open-finance-data.md) for the complete Open Finance sync pipeline sequence, step responsibilities, and failure behavior.

See [`../frontend/sync-open-finance-progress-bar.md`](../frontend/sync-open-finance-progress-bar.md) for how backend `step/status/progressPct` are projected and rendered in the frontend progress bar.
