# Firecrawl Web Search Tool

## Overview

The Teller Agent uses Firecrawl MCP for public-web research. The Mastra runtime keeps the real tool names in execution and traces, while the chat UI displays all Firecrawl tool rows as `web_search`.

## Tool Surface

The agent exposes exactly five Firecrawl-backed tools:

- `firecrawl_search`: discover public sources and current information.
- `firecrawl_scrape`: read a specific public URL.
- `firecrawl_extract`: extract structured facts from one or more public URLs.
- `firecrawl_agent`: run broader multi-source research with bounded polling.
- `firecrawl_agent_status`: check a Firecrawl agent job status.

The Firecrawl MCP client is configured server-side only. It connects to `FIRECRAWL_MCP_URL` with `Authorization: Bearer ${FIRECRAWL_API_KEY}` and filters discovery to the five tool names above.

In the Teller Agent chat route, `firecrawl_agent` and `firecrawl_agent_status` are only activated for explicit deep-research requests such as broad investigations or multi-source research. Normal public/current questions, including simple facts like Selic or exchange rates, keep only `firecrawl_search` and `firecrawl_scrape` active so the chat does not enter slower extraction or polling paths unnecessarily. `firecrawl_extract` is activated when the latest user message explicitly asks for structured extraction, JSON, tables, schemas, or a specific field.

The wrapper exposes per-tool Zod input schemas to the model and normalizes common aliases before calling MCP, such as `firecrawl_extract.url` to `firecrawl_extract.urls[]` and `firecrawl_agent_status.jobId` to `id`.

The POST chat route sends only the latest user message into the Mastra run and relies on the user-scoped Mastra memory thread for prior context. This avoids replaying large hydrated UI histories and old tool parts on every public-web question.

## Usage Boundary

Use Firecrawl only for public/current web facts. Private user financial facts must continue to use `get_user_data`, including balances, transactions, bills, accounts, cards, consents, and any authenticated Teller data.

Firecrawl-backed claims require inline links close to the claim they support. If Firecrawl does not return a usable source URL, the agent should say that the source could not be confirmed.

## Deep Research Polling

`firecrawl_agent` starts the Firecrawl agent job and then polls `firecrawl_agent_status` until the status is `completed`, `failed`, or the configured timeout expires. The default poll interval is 15 seconds, aligned with Firecrawl guidance to poll every 15-30 seconds.

## Environment

Required server-only variables:

```env
FIRECRAWL_API_KEY=
FIRECRAWL_MCP_URL=https://mcp.firecrawl.dev/v2/mcp
FIRECRAWL_REQUEST_TIMEOUT_MS=30000
FIRECRAWL_DEEP_RESEARCH_TIMEOUT_MS=270000
```

Do not expose Firecrawl credentials with `NEXT_PUBLIC_`.

## Failure Behavior

The wrappers return structured safe failures instead of exposing secrets or hanging the chat. Failure codes cover missing or invalid config, MCP discovery failure, missing expected tools, execution failures, rate limits, timeouts, failed agent jobs, and polling expiry.

Mastra observability remains the source of truth for the real `firecrawl_*` tool names, durations, statuses, and execution chain. Sentry captures operational failures that block Firecrawl runtime behavior. Logs may include the failure code, tool name, duration/timeout flag, and discovered names, but must not include API keys, raw Firecrawl payloads, private user data, or detailed financial data.
