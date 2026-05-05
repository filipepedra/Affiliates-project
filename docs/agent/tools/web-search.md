# Firecrawl Web Search Tool

## Overview

The Teller Agent uses Firecrawl MCP for public-web research. The Mastra runtime keeps the real tool names in execution and traces, while the chat UI displays all Firecrawl tool rows as `web_search`.

## Tool Surface

The agent exposes exactly three Firecrawl-backed tools:

- `firecrawl_search`: discover public sources and current information.
- `firecrawl_scrape`: read a specific public URL.
- `firecrawl_extract`: extract structured facts from one or more public URLs.

The Firecrawl integration is configured server-side only. Search calls use Firecrawl's `/v2/search` HTTP API directly, avoiding hosted MCP JSON-schema validation incompatibilities in the chat runtime. Scrape/extract still connect to Firecrawl remote MCP at `https://mcp.firecrawl.dev/${FIRECRAWL_API_KEY}/v2/mcp` by default, matching Firecrawl hosted MCP auth. If `FIRECRAWL_MCP_URL` is explicitly set, the runtime uses that URL and keeps the legacy `Authorization: Bearer ${FIRECRAWL_API_KEY}` header for compatible custom deployments. It filters discovery to the three tool names above. Discovery is cached for the default runtime path so multi-step turns do not repeat the MCP `tools/list` handshake for each tool call.

In the Teller Agent chat route, private-data turns keep only `get_user_data` active. Public-web questions keep to stream-safe tools: `firecrawl_search`, `firecrawl_scrape`, and, for explicit deep-research or structured requests, `firecrawl_extract`. Normal public/current questions, including simple facts like Selic or exchange rates, keep only `firecrawl_search` and `firecrawl_scrape` active so the chat does not enter slower extraction paths unnecessarily.

The wrapper exposes per-tool Zod input schemas to the model and normalizes common aliases before calling MCP, such as `firecrawl_extract.url` to `firecrawl_extract.urls[]`.

The POST chat route sends only the latest user message into the Mastra run and relies on the user-scoped Mastra memory thread for prior context. This avoids replaying large hydrated UI histories and old tool parts on every public-web question.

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
FIRECRAWL_API_URL=https://api.firecrawl.dev
FIRECRAWL_REQUEST_TIMEOUT_MS=30000
```

`FIRECRAWL_API_KEY` is required. `FIRECRAWL_API_URL` is optional and defaults to `https://api.firecrawl.dev` for direct search calls. `FIRECRAWL_MCP_URL` is optional for scrape/extract; when it is absent, the runtime uses `https://mcp.firecrawl.dev/${FIRECRAWL_API_KEY}/v2/mcp`. `FIRECRAWL_REQUEST_TIMEOUT_MS` defaults to 30000 ms. The chat route allows streams up to 300 seconds so bounded multi-step public research can finish.

Do not expose Firecrawl credentials with `NEXT_PUBLIC_`.

## Failure Behavior

The wrappers return structured safe failures instead of exposing secrets or hanging the chat. Failure codes:

- `mcp_config_missing`
- `mcp_config_invalid`
- `mcp_discovery_failed`
- `mcp_tool_unavailable`
- `mcp_execution_failed`
- `mcp_rate_limited`
- `mcp_timeout`

Mastra observability remains the source of truth for the real `firecrawl_*` tool names, durations, statuses, and execution chain. Sentry captures operational failures that block Firecrawl runtime behavior. Logs may include the failure code, tool name, duration/timeout flag, and discovered names, but must not include API keys, raw Firecrawl payloads, private user data, or detailed financial data.
