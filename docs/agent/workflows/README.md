## Overview

This folder exists to hold Teller Agent workflow documentation as the agent grows beyond a single chat-plus-tool loop. Today, the Teller Agent does not have a dedicated Mastra workflow object of its own, and `src/mastra/index.ts` registers `tellerAgent` directly. Keeping this folder now makes the future split explicit and avoids mixing high-level agent behavior docs with tool-specific details. Until dedicated workflows exist, the effective execution flow is the authenticated route calling the agent with request context and durable Postgres-backed memory.

## Diagram

```mermaid
flowchart TD
  A["AgentChatPage mount"] --> B["GET /api/teller-agent"]
  B --> C{"GET successful?"}
  C -- "no" --> D["Keep empty thread + composer active"]
  C -- "yes" --> E{"History exists?"}
  E -- "yes" --> F["Render recalled thread"]
  E -- "no" --> G["POST /api/teller-agent/bootstrap"]
  G --> H["requireUser() + buildRequestContext()"]
  H --> I["tellerAgent.generate(toolChoice: none)"]
  I --> J["Persist one assistant greeting in Mastra storage"]
  J --> K["Return updated thread"]
  F --> L["Normal user chat continues"]
  K --> L
  L --> M["POST /api/teller-agent"]
  M --> N["handleChatStream(... tellerAgent ...)"]
  N --> O["get_user_data when needed"]
```

## Current State

- There is no Teller-specific workflow entry under `workflows` in `src/mastra/index.ts`.
- The Teller path is currently agent-driven rather than workflow-driven.
- Chat memory recall is handled in `src/app/api/teller-agent/route.ts`, while first-message bootstrap lives in `src/app/api/teller-agent/bootstrap/route.ts`.
- `GET /api/teller-agent` is intentionally side-effect free. Automatic first-message creation only happens through the dedicated bootstrap `POST`.
- Mastra persists that memory through the shared Postgres store configured in `src/mastra/storage.ts`, while the route continues to scope it as one thread per authenticated user.

## What Should Live Here Later

Add docs here when the Teller Agent gains explicit multi-step orchestration, for example:

- planner/executor flows
- async background agent jobs
- approval or handoff sequences
- retry policies that span multiple tool calls
- cross-tool workflows with durable intermediate state

## Related Files

- `src/mastra/index.ts`
- `src/app/api/teller-agent/route.ts`
- `src/mastra/agents/teller-agent.ts`
