## Overview

This folder exists to hold Teller Agent workflow documentation as the agent grows beyond a single chat-plus-tool loop. Today, the Teller Agent does not have a dedicated Mastra workflow object of its own, and `src/mastra/index.ts` registers `tellerAgent` directly. Keeping this folder now makes the future split explicit and avoids mixing high-level agent behavior docs with tool-specific details. Until dedicated workflows exist, the effective execution flow is the authenticated route calling the agent with request context and durable Postgres-backed memory.

## Diagram

```mermaid
flowchart TD
  A["/api/teller-agent"] --> B["requireUser()"]
  B --> C["buildRequestContext()"]
  C --> D["handleChatStream(... tellerAgent ...)"]
  D --> E["get_user_data when needed"]
```

## Current State

- There is no Teller-specific workflow entry under `workflows` in `src/mastra/index.ts`.
- The Teller path is currently agent-driven rather than workflow-driven.
- Chat memory and recall are handled in `src/app/api/teller-agent/route.ts`, not by a dedicated workflow orchestration layer.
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
