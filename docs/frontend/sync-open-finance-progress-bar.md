# Open Finance Sync Progress Bar

## Overview

This document explains how the frontend sync progress bar maps backend sync stages into user-facing labels and projected percentages.  
It covers the full flow from sync trigger to polling, including how `step`, `status`, and `progressPct` are produced and consumed.  
It also clarifies the difference between backend step progress and frontend projected progress during `categorization-enqueued`.

## Diagram

```mermaid
flowchart LR
  A["POST /api/open-finance/sync"] --> B["SyncJob created/enqueued"]
  B --> C["Pipeline updates step/status/progress"]
  C --> D["GET /api/open-finance/sync/:jobId (poll every 2s)"]
  D --> E["projectSyncJobForClient"]
  E --> F["SyncProgressBar renders label + percentage"]
```

## Backend stages vs frontend labels

The backend pipeline exposes technical stages (`step`) and progress values, while the frontend groups some stages into macro labels for readability.

| Backend step              | Frontend label                                                          |
| ------------------------- | ----------------------------------------------------------------------- |
| `consents`                | `Sincronizando conexões`                                                |
| `resources`               | `Sincronizando conexões`                                                |
| `accounts-details`        | `Sincronizando contas`                                                  |
| `accounts-balance`        | `Sincronizando contas`                                                  |
| `account-transactions`    | `Sincronizando contas`                                                  |
| `credit-cards-details`    | `Sincronizando cartões`                                                 |
| `bills`                   | `Sincronizando cartões`                                                 |
| `credit-cards-limits`     | `Sincronizando cartões`                                                 |
| `card-transactions`       | `Sincronizando cartões`                                                 |
| `unified`                 | `Categorizando transações`                                              |
| `categorization-enqueued` | `Categorizando transações` or `Analisando transações` (projected phase) |

Notes:

- The visual label shown by the bar is derived from `step` and `categorizationPhase`.
- `QUEUED`, `ERROR`, and `SUCCESS` override stage labels with status-specific messages.
- Dot animation (`...`) is visual-only and does not affect stage semantics.

### `Categorizando transações` vs `Analisando transações`

For `step = categorization-enqueued`, the frontend label is driven by the projected `categorizationPhase` returned by the API:

- `categorizationPhase = "categorizing"` shows `Categorizando transações`.
- `categorizationPhase = "analyzing"` shows `Analisando transações`.

How this phase is computed:

- The API reads the number of remaining uncategorized eligible transactions for the user.
- It projects progress in `61..99` (while job is still `RUNNING`).
- A split threshold at `80` defines the phase:
  - projected progress `<= 80` => `categorizing`;
  - projected progress `> 80` => `analyzing`.

Terminal behavior:

- When remaining reaches `0`, the API returns completion (`SUCCESS`, `100%`) and phase becomes `null`.
- On terminal failure/cancel (`ERROR`/`CANCELED`), phase is also `null`, and the bar shows the terminal status label.

## Progress mapping rules

- The pipeline writes base step progress values using `STEP_PROGRESS` in `syncUserPipeline`.
- The API route `GET /api/open-finance/sync/:jobId` then projects values for frontend display using `projectSyncJobForClient`.
- For non-categorization steps, projected progress follows `STEP_PROGRESS_TARGETS`.
- For `categorization-enqueued` while `RUNNING`, the API projects progress in `61..99` based on remaining uncategorized transactions.
- `SUCCESS` is forced to `100%`.

## Frontend progress bar

- The frontend uses the `useSyncJob` hook, which starts the sync via `POST /api/open-finance/sync`.
- The hook polls every 2s at `GET /api/open-finance/sync/:jobId` to read `status`, `step`, and `progressPct`.
- On `SUCCESS`, `SyncJobProvider` invalidates financial React Query roots once per sync execution using an execution marker (`completionMarker`, derived from `finishedAt ?? updatedAt` in `useSyncJob`) combined with `jobId`.
- This execution marker strategy ensures repeated successful runs still refresh cached balances/summaries even when backend job row reuse keeps the same `jobId`.
- The `progressPct` field is set by the backend at each stage. Values come from the `STEP_PROGRESS` map in `syncUserPipeline`.
- At `categorization-enqueued`, the API projects progress based on remaining uncategorized transactions for the user:
  - while pending categorization exists and job is `RUNNING`, progress is projected in the final range `61..99`;
  - completion (`SUCCESS` + `100%`) is only returned when pending categorization reaches `0`.
  - terminal `ERROR` is returned when retries are exhausted or fanout cap is reached.
- Polling stops when the projected status becomes `SUCCESS/ERROR/CANCELED`.

## Related docs

See [`../backend/sync-open-finance-data.md`](../backend/sync-open-finance-data.md) for the backend pipeline stages and execution flow that produce the sync job updates consumed by the frontend.

See [`../backend/sync-job-state-and-progress.md`](../backend/sync-job-state-and-progress.md) for SyncJob field semantics, mode transitions, and the backend meaning of state/progress metadata.
