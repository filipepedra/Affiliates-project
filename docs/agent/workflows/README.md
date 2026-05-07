## Overview

This folder exists to hold Teller Agent workflow documentation as the agent grows beyond a single chat-plus-tool loop. Today, the Teller Agent does not have a dedicated Mastra workflow object of its own, and `src/mastra/index.ts` registers `tellerAgent` directly. Keeping this folder now makes the future split explicit and avoids mixing high-level agent behavior docs with tool-specific details. Until dedicated workflows exist, the effective execution flow is the authenticated route calling the agent with request context, explicit Mastra `threadId`, and durable Postgres-backed memory.

## Diagram

```mermaid
flowchart TD
  A["Drawer opens"] --> B["POST /api/teller-agent/threads/resolve"]
  B --> D["Reuse active thread or create if missing/stale"]
  D --> F["Return thread plus recalled messages"]
  F --> G{"History exists?"}
  G -- "yes" --> H["Render recalled thread"]
  G -- "no" --> I["POST /api/teller-agent/bootstrap { threadId }"]
  I --> J["requireUser() + buildRequestContext()"]
  J --> J1["Recall #1 before generate"]
  J1 --> J2{"History exists?"}
  J2 -- "yes" --> J3["Return existing history"]
  J2 -- "no" --> K["tellerAgent.generate(toolChoice: none)"]
  K --> K1["Recall #2 before persist"]
  K1 --> K2{"History exists?"}
  K2 -- "yes" --> K3["Return reconciled race winner"]
  K2 -- "no" --> L["Persist one assistant greeting in Mastra storage"]
  L --> M["Recall #3 and return persisted thread"]
  H --> N["Normal user chat continues"]
  J3 --> N
  K3 --> N
  M --> N
  N --> O["POST /api/teller-agent { threadId, messages }"]
  O --> P["handleChatStream(... tellerAgent ...)"]
  P --> Q["get_user_data when needed"]
```

## Current State

- There is no Teller-specific workflow entry under `workflows` in `src/mastra/index.ts`.
- The Teller path is currently agent-driven rather than workflow-driven.
- Chat memory recall is handled in `src/app/api/teller-agent/route.ts` and also returned by drawer thread resolve to avoid an extra client fetch on initial drawer open. First-message bootstrap lives in `src/app/api/teller-agent/bootstrap/route.ts`.
- Thread resolve/list/create/select live under `src/app/api/teller-agent/threads/*`.
- `GET /api/teller-agent?threadId=<id>` is intentionally side-effect free. Automatic first-message creation only happens through the dedicated bootstrap `POST`.
- The drawer may create a new thread when no active thread exists or the active thread is stale.
- Mastra persists memory through the shared Postgres store configured in `src/mastra/storage.ts`, with user ownership enforced by `resourceId = teller-agent-chat:<local-user-id>`.
- Thread metadata tracks `active`, `lastUserMessageAt`, `selectedAt`, `origin`, and `legacyMigrated`. Only user chat messages refresh `lastUserMessageAt`; bootstrap assistant messages do not.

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
