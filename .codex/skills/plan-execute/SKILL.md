---
name: plan-execute
description: Execute approved implementation plans for coding agents. Use when the user wants to implement a plan.
---

# Plan Execute

## General guidelines

- Suggest pragmatic improvements when they reduce risk, complexity, or ambiguity.
- Treat the approved plan as the source of intent and outcomes; adapt implementation details when needed and document meaningful deviations in the final report.
- If there are Figma links in the plan, use $figma to check each detail and implement it as closely as possible.
- If there is frontend code in the plan use $frontend-code.
- After plan execution, always follow the "Test, debug and fix" section before finalizing.

## Test, debug and fix

### Unit and integration tests
- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code.

### E2E tests
- Apply E2E steps only when E2E validation is part of the plan scope.
- Start app using npm run dev.
- Start Inngest when the plan includes background jobs, event-driven sync, or categorization pipelines; otherwise skip it.
- Wait for the server to be "ready".
- With $agent-browser, access the dev server URL at the port provided in npm run dev.
- Run all E2E tests included in the plan.
- Use logs to identify failures and fix the code.
- You have access to database with $neon at your disposal, use if necessary.

**Don't stop fixing until**
- All relevant tests in scope pass.
- Acceptance criteria are satisfied.
