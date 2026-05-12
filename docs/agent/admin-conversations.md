# Admin Teller Agent Conversation Viewer

## Overview

The admin conversation viewer is a read-only screen for reviewing current-format Teller Agent conversations. It is available at `/admin/teller-agent/conversas` and is backed by admin-only APIs that read Mastra PostgreSQL storage tables directly through server-side helpers. The feature renders the same shared Teller Agent transcript components as the user chat for text, reasoning, tool summaries, and chart cards, while keeping admin-only full tool debug visibility for input, output, and errors. SQL, raw Mastra payloads, and composer controls are not rendered. It is designed for operational support and debugging without creating an admin reply surface.

## Diagram

```mermaid
flowchart LR
  Admin[Admin user] --> Page[/admin/teller-agent/conversas]
  Page --> ListHook[React Query list hook]
  Page --> DetailHook[React Query detail hook]
  ListHook --> ListAPI[GET /api/admin/teller-agent/conversations]
  DetailHook --> DetailAPI[GET /api/admin/teller-agent/conversations/:threadId]
  ListAPI --> Helper[admin Teller Agent helper]
  DetailAPI --> Helper
  Helper --> Threads[mastra_threads]
  Helper --> Messages[mastra_messages]
  Helper --> Users[User]
```

## Route and access control

- UI route: `/admin/teller-agent/conversas`
- Admin menu entry: `/api/admin/routes` includes `Teller Agent Conversas`.
- API routes:
  - `GET /api/admin/teller-agent/conversations`
  - `GET /api/admin/teller-agent/conversations/[threadId]`
- Both API routes call `requireAdmin()` before querying data.
- The client route also sits under the existing `/admin` layout, so non-admin users receive the current admin redirect/denial behavior.

## Data scope

The helper only includes current-format Teller Agent threads where:

```sql
mastra_threads."resourceId" = 'teller-agent-chat:' || "User".id
```

Legacy fixed-thread IDs such as `teller-agent:<user-id>` are excluded. Deep-linked detail requests can load a current-format thread even when it is outside the selected list period. Period filters apply only to the list endpoint.

## API contract

### `GET /api/admin/teller-agent/conversations`

Query parameters:

- `page`: positive integer, default `1`.
- `periodDays`: `7`, `30`, or `90`, default `90`.
- `search`: optional case-insensitive user name/email search.
- `userId`: optional exact user ID filter, used by the admin user combobox.
- `threadId`: optional exact thread ID filter for the list.

The endpoint returns up to 50 rows per page inside a `{ conversations, pagination, filters }` envelope. Each row includes thread ID, user ID, user name/email, title with `Nova conversa` fallback, `createdAt`, `updatedAt`, `latestActivityAt`, total message count, user message count, and latest user-message preview. The `search` filter is exposed in the admin UI as a name/email search and escapes SQL LIKE wildcards (`%`, `_`, and `\\`) before matching.

Invalid filters, including string filters longer than 256 characters, return a Portuguese `400` response. Unexpected failures are captured in Sentry with route/admin/filter metadata only; the list route records only boolean filter presence such as `hasThreadId`, not raw identifiers beyond the admin user ID.

### `GET /api/admin/teller-agent/conversations/[threadId]`

The endpoint validates that the thread belongs to the current-format Teller Agent scope. Missing, legacy, or out-of-scope threads return a safe Portuguese `404` without leaking content.

The response includes conversation metadata and up to the latest 200 user/assistant messages, returned in chronological order, with:

- `role`: `user` or `assistant` only.
- `text`: displayable text extracted from plain text or Mastra JSON text parts.
- `parts`: displayable text, `reasoning`, and `tool-*` parts needed to render the same reasoning and tool history shown in the user chat.
- `createdAt`: message timestamp.

Tool input/output payloads and reasoning text are returned only inside the admin-only detail endpoint so the read-only UI can mirror the user's chat history and expose full debugging details; they must not be logged. Messages whose normalized `parts` are empty are dropped from the detail response, so the returned message count can be lower than the list `messageCount`. User chat uses the same transcript renderer and enables full generic-tool debug only when the browser hostname is exactly `localhost`, `127.0.0.1`, or `::1`. On any non-local hostname, and during server/pre-hydration fallback, user chat uses non-expandable tool summaries, so generic tool input/output payloads are not visible in the user-chat DOM. `tool-build_chart` output is parsed by the shared chart renderer in both contexts and both debug modes: valid completed chart payloads render as `TellerAgentChartCard`, while pending or invalid chart tools fall back to the generic tool card behavior for that context.

## Privacy and logging rules

- Do not log message content, SQL, raw Mastra payloads, tool inputs/outputs, or user financial details.
- Sentry captures unexpected API failures with route, admin user ID, thread ID when present, failure class, and safe filter/result metadata only.
- Internal logs remain concise and operational; they should identify the failing admin route without including conversation content.

## UI behavior

The page uses a desktop-first split view:

- Left pane: period selector, admin user combobox matching `/admin/financas`, optional name/email search, optional thread ID filter, and paginated conversation list.
- Right pane: selected read-only conversation detail.

On first load without `threadId`, the page selects the most recent list item and updates the URL with `?threadId=<id>`. Selecting a user in the combobox filters the list by exact `userId`; if the previous `threadId` is no longer visible, the page switches to the first visible conversation or clears the thread selection when none match. Clicking another list item replaces the URL and loads that detail. The UI renders messages, reasoning blocks, shared chart cards, and expandable tool history cards with the same display components, centered transcript width, spacing, and user bubble shape used by the Teller Agent drawer, but it does not render composer, send button, quick actions, or extra per-message metadata. The admin viewer always passes full tool debug mode, so generic tool cards remain expandable regardless of hostname. The Teller Agent drawer chooses its transcript tool mode from the browser hostname: local hostnames (`localhost`, `127.0.0.1`, `::1`) show expandable generic tool cards with debug payloads, while non-local hostnames use `summary` tool mode where cards still appear but have no chevron, cannot be expanded, and do not render input/output payloads.

## Validation steps

1. Run the targeted Jest tests for the helper, API routes, and page.
2. Run `npx tsc --noEmit`.
3. Start the app with `npm run dev`.
4. Log in as an admin and open `http://localhost:3000/admin`; confirm the `Teller Agent Conversas` entry appears.
5. Open `http://localhost:3000/admin/teller-agent/conversas`; confirm auto-selection, URL `threadId`, list filters, pagination, chronological read-only messages, reasoning blocks, shared chart cards for completed `tool-build_chart` output, expandable generic tool history cards with input/output debug details, and absence of send/composer controls.
6. Log in as a non-admin and confirm the existing admin access denial/redirect behavior prevents conversation data access.
