# Move Open Finance sync to server job and show global progress bar

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan follows the repository plan requirements in `./.agents/PLANS.md` and must be maintained accordingly.

## Purpose / Big Picture

After this change, a logged-in user will see a global sync progress bar that stays visible across routes while the Open Finance sync job runs. The sync trigger will be handled by a background job (`POST /api/open-finance/sync` with trigger `CLIENT`) instead of the home page calling sync functions directly. The progress bar will be sticky above the header, show a circular progress ring with the percentage inside, and display the current step in Portuguese. The bar should auto-hide two seconds after a terminal status. The change is verifiable by starting the app, logging in, and watching the global bar appear and update while the sync job runs.

## Progress

- [x] (2026-01-15 15:00Z) Plan drafted and diagram reviewed with user.
- [x] (2026-01-15 18:30Z) Implement server endpoint for latest SyncJob lookup.
- [x] (2026-01-15 18:30Z) Update sync hook to bootstrap from latest job, enforce “success < 1h” skip rule, and poll job status.
- [x] (2026-01-15 18:30Z) Move progress UI into a global layout component with shadcn Radial Chart (Text).
- [x] (2026-01-15 18:30Z) Remove home-page direct sync orchestration and old progress logic.
- [x] (2026-01-15 18:30Z) Add/update tests for new API route and sync hook behavior.
- [x] (2026-01-18 10:45Z) Validate behavior manually and run automated checks.

## Surprises & Discoveries

- The global sync bar works as expected: appears automatically, shows progress/steps, and auto-hides.
- Admin sync-all page works and shows local loading state.
- "Radial Chart - Text" integration works well for the progress ring.

## Decision Log

- Decision: Enforce the “no re-trigger if SUCCESS < 1h” rule on the client only, using `createdAt` from the latest SyncJob.
  Rationale: User explicitly requested client-only enforcement and chose `createdAt` as the timestamp.
  Date/Author: 2026-01-15 / Codex
- Decision: Add a new endpoint `GET /api/open-finance/sync/latest` to let the layout attach to the latest job across routes.
  Rationale: Layout needs the latest job without an existing jobId to resume polling after navigation.
  Date/Author: 2026-01-15 / Codex
- Decision: Place the progress bar in `src/components/layout.tsx` as a sticky element above the header, with the header offset below it.
  Rationale: Requirement to keep the bar visible across routes and sticky above the header.
  Date/Author: 2026-01-15 / Codex
- Decision: Use the shadcn UI “Radial Chart - Text” component for the circular progress ring instead of a custom SVG.
  Rationale: User requested the shadcn radial chart component for the progress bar visual.
  Date/Author: 2026-01-15 / Codex

## Outcomes & Retrospective

- Not completed yet.

## Context and Orientation

The current sync orchestration lives in `src/app/page.tsx`, where the home page calls client-side sync functions (consents, accounts, cards, transactions, and unified) and manages a linear progress bar. There is already a server endpoint `POST /api/open-finance/sync` in `src/app/api/open-finance/sync/route.ts` that enqueues a SyncJob. The sync job status can be read by `GET /api/open-finance/sync/[jobId]` in `src/app/api/open-finance/sync/[jobId]/route.ts`, which returns `status`, `step`, and `progressPct` fields from the `SyncJob` table in `prisma/schema.prisma`. The layout component `src/components/layout.tsx` is a client component that renders the header, main content, and global UI like toasts.

A SyncJob is the database record that tracks sync execution. The `SyncJobStatus` enum includes `PENDING`, `RUNNING`, `SUCCESS`, `ERROR`, and `CANCELED`. The pipeline updates `step` and `progressPct` as it runs (see `docs/backend/sync-open-finance-data.md` for the order of steps). The UI must use Portuguese labels for user-facing messages and must keep the app’s fonts and colors (use existing Tailwind tokens).

## Plan of Work

### Code

1. Add a new API route that returns the most recent SyncJob for the logged-in user.
   - Create `src/app/api/open-finance/sync/latest/route.ts`.
   - Authenticate with Clerk like the other sync routes.
   - Look up the current user in `prisma.user` by `clerkId`.
   - Query `prisma.syncJob.findFirst` ordered by `createdAt: "desc"` and filtered by `userId`.
   - Return `job: null` if no SyncJob exists. Otherwise return a minimal payload: `jobId`, `status`, `step`, `progressPct`, `createdAt`, `error`, `message`.
   - Keep errors in English for logs and API response, but return safe messages (no PII).

2. Extend the sync hook to bootstrap from the latest job and to decide whether to trigger a new sync.
   - Update `src/hooks/use-sync-job.ts` to add a `bootstrap` flow:
     - Add a new `initialize` or `bootstrap` function called by the layout when the user is authenticated.
     - `GET /api/open-finance/sync/latest` to fetch the most recent job.
     - If status is `PENDING` or `RUNNING`, attach to that jobId and start polling.
     - If status is `SUCCESS` and `createdAt` is within the last hour, do not trigger a new job and keep the bar hidden.
     - Otherwise, call `POST /api/open-finance/sync` (empty body) to enqueue a new job.
   - Keep polling behavior with 2-second interval and stop when status is `SUCCESS`, `ERROR`, or `CANCELED`.
   - Keep error messages in Portuguese for UI (e.g., “Não foi possível iniciar a sincronização” and “Não foi possível atualizar o status da sincronização”).
   - Add a `shouldShow` or `isVisible` flag that is true while `status` is `PENDING` or `RUNNING`, and remains true for 2 seconds after a terminal status to allow the UI to show success/error.

3. Build a dedicated UI component for the global sync bar with a circular progress ring.
   - Create `src/components/sync-progress-bar.tsx`.
   - The component consumes the hook data: `status`, `progressPct`, `step`, `error`, and `isVisible`.
   - Render a sticky bar with height 56px that sits above the header and pushes content down.
   - Render a circular progress ring using the shadcn UI “Radial Chart - Text” example from the charts docs, adapted to the app’s tokens. Use the app’s existing color tokens (`text-foreground`, `text-muted-foreground`, `bg-background`, `border-border`, `text-primary`) so fonts and colors remain consistent.
   - Use `progressPct` as the radial chart value and show a clamped 0–100 percent text inside the ring.
   - For the label, map SyncJob `step` values to Portuguese strings:
     - `consents`: “Sincronizando conexões…”
     - `accounts-details`: “Sincronizando contas…”
     - `accounts-balance`: “Atualizando saldos…”
     - `account-transactions`: “Sincronizando transações…”
     - `credit-cards-details`: “Sincronizando cartões…”
     - `bills`: “Sincronizando faturas…”
     - `credit-cards-limits`: “Atualizando limites…”
     - `card-transactions`: “Sincronizando transações do cartão…”
     - `unified`: “Unificando transações…”
     - `categorization-enqueued`: “Categorizando transações…”
     - `null` or unknown: “Sincronizando dados…”
   - If `status` is `ERROR`, show “❌ Erro na sincronização” and a short error detail from `message` or `error` (Portuguese fallback if empty).
   - Add the component to `docs/frontend/components.md` with a short description (required when adding a new component).

4. Move the progress bar into the global layout and make it sticky above the header.
   - Update `src/components/layout.tsx`:
     - Import `useCurrentUser` and the new `SyncProgressBar` component.
     - Only run the sync bootstrap after a user is authenticated. Use a ref guard so it runs once per app load.
     - Render the `SyncProgressBar` above the header.
     - Offset the header with `top-[56px]` and keep the header sticky so it sits under the bar.
   - Ensure layout keeps the existing typography and colors (no new fonts).

5. Remove the home page’s direct sync orchestration and the old progress bar.
   - In `src/app/page.tsx`, remove the multi-stage client sync logic (consent/account/card/transaction sync triggers), the linear progress bar, and related state.
   - Keep data-fetching hooks for reading consents/accounts/cards so the UI still renders from the DB.
   - Remove unused imports and state related only to the old progress system.

### Product Analytics (optional)

- No new events required. Existing analytics remain unchanged.

### Logs

- Sentry: capture unexpected failures in the new `latest` API route (reuse current patterns in sync routes).
- Logs: keep server logs in English; do not log PII or Open Finance payloads.

## Diagram

Mermaid flow from plan creation:

    flowchart TD
      A[App layout mounts] --> B{User authenticated?}
      B -- no --> B1[Wait for login]
      B -- yes --> C[GET /api/open-finance/sync/latest]

      C --> D{Latest job status?}
      D -- PENDING or RUNNING --> D1[Attach to jobId]
      D -- SUCCESS within 1h (by createdAt) --> D2[Skip trigger]
      D -- SUCCESS older than 1h OR ERROR or CANCELED or none --> E[POST /api/open-finance/sync]

      E --> E1[Receive jobId + status]
      D1 --> F[Start polling job status]
      E1 --> F

      F --> G[GET /api/open-finance/sync by jobId every 2s]
      G --> H[Update UI from SyncJob: progressPct + step + status]
      H --> I{Status terminal?}
      I -- no --> F
      I -- yes --> J[Hide bar after 2s]

      subgraph UI
        H --> K[Sticky bar above header]
        K --> L[Circular progress ring with percent text]
        K --> M[Portuguese step label + error state]
      end

      subgraph Server
        E --> N[enqueueSyncJob trigger CLIENT]
        N --> O[Inngest sync pipeline updates SyncJob]
        G --> P[Read SyncJob by id]
        C --> Q[Read latest SyncJob for user]
      end

## Figma (optional)

- None.

## Concrete Steps

1. Create the latest SyncJob endpoint.
   - Working directory: repository root.
   - Add file `src/app/api/open-finance/sync/latest/route.ts` with auth + `findFirst` query.
   - Expected result: calling the route returns `job: null` or the latest job for the logged-in user.

2. Update `src/hooks/use-sync-job.ts`.
   - Add a bootstrap method and internal “skip if success < 1h” check using `createdAt`.
   - Add `isVisible` handling with a 2-second hide delay after terminal status.
   - Ensure Portuguese error messages for UI.

3. Add `src/components/sync-progress-bar.tsx` with the sticky bar UI and circular progress ring.
   - Use the shadcn UI “Radial Chart - Text” chart component for the ring.
   - Include percent text centered inside the ring.
   - Use Tailwind tokens for colors and typography.

4. Update `src/components/layout.tsx` to render the bar above the header and to bootstrap after login.
   - Add `top-[56px]` to the header sticky offset so the bar sits above it.

5. Remove old home sync logic in `src/app/page.tsx`.
   - Delete old progress bar UI and sync orchestration logic.
   - Ensure the dashboard still loads using existing data-fetching hooks.

6. Update docs and tests.
   - Add component entry to `docs/frontend/components.md`.
   - Add tests for the new API route and for the sync hook behavior.

## Tests

- Add `src/app/api/open-finance/sync/latest/route.test.ts` to cover:
  - 401 when unauthenticated.
  - 404 when user not found.
  - Returns latest job for the user, not other users.
- Update or add hook tests for `use-sync-job.ts` to cover:
  - Attaches to existing PENDING/RUNNING job.
  - Skips trigger when last SUCCESS createdAt < 1 hour.
  - Triggers POST when last SUCCESS is older than 1 hour or when last status is ERROR/CANCELED.

## Validation and Acceptance

- Run `npm run test` and expect all tests to pass. The new sync latest route test and hook tests should fail before changes and pass after.
- Start the app with `npm run dev` and log in.
- Observe:
  - The sticky progress bar appears above the header during a sync.
  - The circular ring shows the percent value inside.
  - The label updates with Portuguese step names as the job progresses.
  - The bar hides two seconds after `SUCCESS` or `ERROR`.
  - Navigating to a different route keeps the bar visible while the job runs.
  - If the last `SUCCESS` job is within 1 hour (based on `createdAt`), no new job is triggered.

## Idempotence and Recovery

- The new endpoint is read-only and safe to call repeatedly.
- The bootstrap logic should be guarded with a ref so it runs once per app load.
- If the sync trigger fails, the UI shows a Portuguese error message and can be retried by reloading the app.

## Artifacts and Notes

- Example expected payload from `GET /api/open-finance/sync/latest`:

  {
  "job": {
  "jobId": "job_123",
  "status": "RUNNING",
  "step": "accounts-details",
  "progressPct": 30,
  "createdAt": "2026-01-15T14:30:00.000Z",
  "message": null,
  "error": null
  }
  }

## Interfaces and Dependencies

- `src/app/api/open-finance/sync/latest/route.ts` must expose:

  export async function GET(request: Request): Promise<NextResponse>

- `src/hooks/use-sync-job.ts` should export:

  export function useSyncJob(): {
  jobId: string | null;
  status: "PENDING" | "RUNNING" | "SUCCESS" | "ERROR" | "CANCELED" | null;
  progressPct: number;
  step: string | null;
  error: string | null;
  isRunning: boolean;
  isVisible: boolean;
  start: () => Promise<string>;
  bootstrap: (enabled: boolean) => void;
  }

- `src/components/sync-progress-bar.tsx` should accept a `SyncJob` UI state object or read directly from `useSyncJob`, and render the shadcn Radial Chart (Text) variant for the percent indicator.

Plan change note: Updated on 2026-01-15 to use the shadcn “Radial Chart - Text” component instead of a custom SVG for the circular progress ring.
Plan change note: Updated on 2026-01-15 to record implementation progress and completed steps through tests; validation still pending.
