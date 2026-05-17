# Admin Teller Agent Conversation Viewer

## Overview

The admin conversation viewer is a read-only screen for reviewing current-format Teller Agent conversations. It is available at `/admin/teller-agent/conversas` and is backed by admin-only APIs that read Mastra PostgreSQL storage tables directly through server-side helpers. The feature renders the same shared Teller Agent transcript components as the user chat for text, reasoning, redacted tool summaries, and chart cards, but explicitly opts into the persistent admin timeline display mode. Generic tool payloads are redacted in admin detail API responses; valid `tool-build_chart` output is preserved so chart cards continue to render. SQL, raw Mastra payloads, and composer controls are not rendered. It is designed for operational support and debugging without creating an admin reply surface.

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
- The `/admin` layout performs server-side `requireAdmin()` gating and redirects unauthorized users to `/`, while API routes keep their own `requireAdmin()` checks.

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

Query parameters:

- `beforeMessageId`: optional message cursor, max 256 characters. When present, the endpoint returns messages older than that message.
- `limit`: positive integer, max `200`, default `200`. The server fetches `limit + 1` internally to compute pagination.

The endpoint validates that the thread belongs to the current-format Teller Agent scope. Missing, legacy, or out-of-scope threads return a safe Portuguese `404` without leaking content.

The response includes conversation metadata, chronological user/assistant messages, and `pagination: { limit, hasMore, nextBeforeMessageId }`. Initial loads return the latest messages in chronological order. Older-page loads use `beforeMessageId`; the UI prepends older pages and keeps the transcript chronological. Each message includes:

- `role`: `user` or `assistant` only.
- `text`: displayable text extracted from plain text or Mastra JSON text parts.
- `parts`: displayable text, `reasoning`, and `tool-*` parts needed to render the same reasoning and tool history shown in the user chat.
- `createdAt`: message timestamp.

Reasoning text is returned only inside the admin-only detail endpoint so the read-only UI can mirror the user's chat history; it must not be logged. Non-error generic tool output payloads are not returned raw. They are replaced with deterministic redaction summary objects containing `redacted: true`, a safe reason string, and structural metadata such as type, object key names, array item counts, or string length. Error tool cards preserve raw input, output, and `errorText` payloads for admin debugging across all tools. `tool-get_user_data` also preserves the generated SQL input for debugging failed database reads, while successful result rows/output payloads remain redacted. Valid `tool-build_chart` inputs and all chart outputs are preserved for chart contract debugging and for the shared chart renderer. Messages whose normalized `parts` are empty are dropped from the detail response, so the returned message count can be lower than the list `messageCount`.

### Transcript display modes

User chat uses the same transcript renderer and enables full generic-tool debug only when the browser hostname is exactly `localhost`, `127.0.0.1`, or `::1`. On any non-local hostname, and during server/pre-hydration fallback, user chat uses non-expandable tool summaries, so generic tool input/output payloads are not visible in the user-chat DOM. User chat opts into `transient_user_sequence`, where active tool cards act as temporary progress feedback and completed generic cards disappear before final assistant text is revealed; old persisted completed generic cards are not replayed. Admin conversation review opts into `persistent_timeline`, where running, completed, and error tool cards stay visible permanently for audit/debug review. Semantic failure envelopes persisted by older tool runs (`{ error: true }` or `ok: false`) are normalized to error tool state in admin detail responses and rendered with the error badge instead of the completed badge. `tool-build_chart` output is parsed by the shared chart renderer in both contexts and both debug modes: valid completed chart payloads render as `TellerAgentChartCard`; in admin/persistent mode, the full tool card remains visible alongside the chart artifact, while user/transient mode immediately replaces a valid completed chart tool card with the chart artifact.

Successful detail responses persist an immutable row in `admin_teller_agent_conversation_access_audits` with admin user ID, target user ID, thread ID, optional cursor, requested message limit, returned message count, `hasMore`, request IP, user agent, request/correlation ID when provided by the platform, and timestamp. Audit persistence failures are treated as fail-closed request failures: the route captures/logs a distinct audit failure and returns a Portuguese `500` without leaking conversation content.

## Privacy and logging rules

- Do not log message content, SQL, raw Mastra payloads, raw tool inputs/outputs, or user financial details.
- Sentry captures unexpected API failures with route, admin user ID, raw thread ID only on detail/audit failures, boolean `hasThreadId` on list failures, failure class, and safe filter/result metadata only.
- Internal logs remain concise and operational; they should identify the failing admin route without including conversation content.

## UI behavior

The page uses a desktop-first split view:

- Left pane: period selector, admin user combobox matching `/admin/financas`, optional name/email search, optional thread ID filter, and paginated conversation list.
- Right pane: selected read-only conversation detail.

On first load without `threadId`, the page selects the most recent list item and updates the URL with `?threadId=<id>`. Selecting a user in the combobox filters the list by exact `userId`; an existing `threadId` query parameter is preserved even when it is outside the active list filters so support/debug deep links to historical threads can still load through the detail API. Clicking another list item replaces the URL and loads that detail. When the detail response has `pagination.hasMore`, a `Carregar mensagens anteriores` button appears above the transcript; clicking it fetches the next older page and prepends those messages while preserving chronological order. The UI renders messages, reasoning blocks, shared chart cards, and expandable tool history cards with the same display components, centered transcript width, spacing, and user bubble shape used by the Teller Agent drawer, but it does not render composer, send button, quick actions, or extra per-message metadata. The admin viewer always passes full tool debug mode and `persistent_timeline`, so generic tool cards remain expandable regardless of hostname, generic payload content is the server-provided redaction summary rather than raw payloads, and completed chart conversations show both the chart artifact and its full debug tool card. The Teller Agent drawer chooses only its debug detail level from the browser hostname: local hostnames (`localhost`, `127.0.0.1`, `::1`) show expandable generic tool cards with debug payloads, while non-local hostnames use `summary` tool mode where transient progress cards appear without a Radix collapsible wrapper, cannot be expanded, and do not render input/output payloads.

## Validation steps

1. Run the targeted Jest tests for the helper, API routes, and page.
2. Run `npx tsc --noEmit`.
3. Start the app with `npm run dev`.
4. Log in as an admin and open `http://localhost:3000/admin`; confirm the `Teller Agent Conversas` entry appears.
5. Open `http://localhost:3000/admin/teller-agent/conversas`; confirm auto-selection, URL `threadId`, list filters, list pagination, chronological read-only messages, older-message pagination button when available, reasoning blocks, shared chart cards for completed `tool-build_chart` output, expandable generic tool history cards with redacted payload summaries, and absence of send/composer controls.
6. Log in as a non-admin and confirm the existing admin access denial/redirect behavior prevents conversation data access.
