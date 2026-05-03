# Firecrawl Web Search Tool

## Overview

The Teller Agent uses Firecrawl MCP for public-web research. The Mastra runtime keeps the real tool names in execution and traces, while the chat UI displays all Firecrawl tool rows as `web_search`.

## Tool Surface

The agent exposes exactly three Firecrawl-backed tools:

- `firecrawl_search`: discover public sources and current information.
- `firecrawl_scrape`: read a specific public URL.
- `firecrawl_extract`: extract structured facts from one or more public URLs.

The Firecrawl MCP client is configured server-side only. It connects to `FIRECRAWL_MCP_URL` with `Authorization: Bearer ${FIRECRAWL_API_KEY}` and filters discovery to the three tool names above.

In the Teller Agent chat route, public-web questions keep to stream-safe tools: `firecrawl_search`, `firecrawl_scrape`, and, for explicit deep-research or structured requests, `firecrawl_extract`. Normal public/current questions, including simple facts like Selic or exchange rates, keep only `firecrawl_search` and `firecrawl_scrape` active so the chat does not enter slower extraction paths unnecessarily.

The wrapper exposes per-tool Zod input schemas to the model and normalizes common aliases before calling MCP, such as `firecrawl_extract.url` to `firecrawl_extract.urls[]`.

The POST chat route sends only the latest user message into the Mastra run and relies on the user-scoped Mastra memory thread for prior context. This avoids replaying large hydrated UI histories and old tool parts on every public-web question.

## Usage Boundary

Use Firecrawl only for public/current web facts. Private user financial facts must continue to use `get_user_data`, including balances, transactions, bills, accounts, cards, consents, and any authenticated Teller data.

Firecrawl-backed claims require inline links close to the claim they support. If Firecrawl does not return a usable source URL, the agent should say that the source could not be confirmed.

## Deep Research

Deep research in chat is model-led over repeated search/scrape/extract calls so the UI can keep receiving tool events while the answer is built. The branch intentionally does not expose Firecrawl's asynchronous agent/status tools in chat; that path needs a separate background orchestration contract before returning to the product surface.

## Environment

Required server-only variables:

```env
FIRECRAWL_API_KEY=
FIRECRAWL_MCP_URL=https://mcp.firecrawl.dev/v2/mcp
FIRECRAWL_REQUEST_TIMEOUT_MS=30000
```

Do not expose Firecrawl credentials with `NEXT_PUBLIC_`.

## Failure Behavior

The wrappers return structured safe failures instead of exposing secrets or hanging the chat. Failure codes cover missing or invalid config, MCP discovery failure, missing expected tools, execution failures, rate limits, and request timeouts.

Mastra observability remains the source of truth for the real `firecrawl_*` tool names, durations, statuses, and execution chain. Sentry captures operational failures that block Firecrawl runtime behavior. Logs may include the failure code, tool name, duration/timeout flag, and discovered names, but must not include API keys, raw Firecrawl payloads, private user data, or detailed financial data.
