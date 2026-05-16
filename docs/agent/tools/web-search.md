# Firecrawl Web Search Tool

## Overview

The Teller Agent uses Firecrawl MCP for public-web research. The Mastra runtime keeps the real tool names in execution and traces, while the chat UI displays search/scrape tool rows as `Buscar na web` and extraction tool rows as `Ler página`.

## Tool Surface

The agent exposes exactly three Firecrawl-backed tools:

- `firecrawl_search`: discover public sources and current information.
- `firecrawl_scrape`: read a specific public URL.
- `firecrawl_extract`: extract structured facts from one or more public URLs.

The Firecrawl MCP client is configured server-side only. By default it connects to Firecrawl remote MCP at `https://mcp.firecrawl.dev/${FIRECRAWL_API_KEY}/v2/mcp`, matching Firecrawl hosted MCP auth. If `FIRECRAWL_MCP_URL` is explicitly set, the runtime uses that URL and keeps the legacy `Authorization: Bearer ${FIRECRAWL_API_KEY}` header for compatible custom deployments. It filters discovery to the three tool names above. Discovery is cached for the default runtime path so multi-step turns do not repeat the MCP `tools/list` handshake for each tool call.

In the Teller Agent chat route, all registered Teller Agent tools are available on every turn. The route does not pass Mastra `activeTools`; the model decides whether to call `get_user_data` or the Firecrawl tools from the system prompt, tool descriptions, and conversation context.

The wrapper exposes per-tool Zod input schemas to the model and normalizes common aliases before calling MCP. `firecrawl_extract.url` is converted to `firecrawl_extract.urls[]` when canonical `urls[]` is absent, `firecrawl_search.q` is converted to `firecrawl_search.query` when canonical `query` is absent, and aliases are dropped when canonical values are present.

The POST chat route sends only the latest user message into the Mastra run and relies on the user-scoped Mastra memory thread for prior context. This avoids replaying large hydrated UI histories and old tool parts on every public-web question.

Each chat turn seeds Firecrawl observability metadata in the Mastra request context. Every Firecrawl wrapper execution logs `tool_observed` with the tool name, tools used so far in the turn, cumulative call count, cumulative Firecrawl duration, failure and timeout counts, and whether elapsed turn time is approaching the chat stream window. These logs intentionally avoid raw prompts, URLs, API keys, Firecrawl payloads, and private financial details.

## Usage Boundary

Use Firecrawl only for public/current web facts. Private user financial facts must continue to use `get_user_data`, including balances, transactions, bills, accounts, cards, consents, and any authenticated Teller data.

Firecrawl-backed claims require inline links close to the claim they support. If Firecrawl does not return a usable source URL, the agent should say that the source could not be confirmed.

## Deep Research

Deep research in chat is model-led over repeated search/scrape/extract calls so the UI can keep receiving tool events while the answer is built. The branch intentionally does not expose Firecrawl's asynchronous agent/status tools in chat; that path needs a separate background orchestration contract before returning to the product surface.

## Environment

Server-only variables:

```env
FIRECRAWL_API_KEY=
FIRECRAWL_MCP_URL=
FIRECRAWL_API_URL=
FIRECRAWL_REQUEST_TIMEOUT_MS=30000
```

`FIRECRAWL_API_KEY` is required. `FIRECRAWL_MCP_URL` is optional; when it is absent, the runtime uses `https://mcp.firecrawl.dev/${FIRECRAWL_API_KEY}/v2/mcp`. If `FIRECRAWL_API_URL` is set instead, the runtime appends `/${FIRECRAWL_API_KEY}/v2/mcp` to it. `FIRECRAWL_REQUEST_TIMEOUT_MS` defaults to 30000 ms. The chat route allows streams up to 300 seconds so bounded multi-step public research can finish.

Do not expose Firecrawl credentials with `NEXT_PUBLIC_`.

## Failure Behavior

The wrappers return structured safe failures for runtime MCP failures instead of exposing secrets or hanging the chat. Mastra validation-error envelopes from local wrapper input/output validation are thrown after execution so newly persisted failed calls use an error state instead of a successful output containing `{ error: true }`. The transcript/admin UI also treats legacy safe-failure outputs such as `ok: false` as error badges.

Failure codes:

- `mcp_config_missing`
- `mcp_config_invalid`
- `mcp_discovery_failed`
- `mcp_tool_unavailable`
- `mcp_execution_failed`
- `mcp_rate_limited`
- `mcp_timeout`

Mastra observability remains the source of truth for the real `firecrawl_*` tool names, durations, statuses, and execution chain. Sentry captures operational failures that block Firecrawl runtime behavior. Validation rethrows sanitize error causes to safe code/message metadata before they can reach Sentry or PostHog. Logs may include the failure code, tool name, per-call and cumulative Firecrawl duration, call counts, timeout counts, stream-window proximity, and discovered names, but must not include API keys, raw Firecrawl payloads, private user data, URLs, prompts, or detailed financial data.
