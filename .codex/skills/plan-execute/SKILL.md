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
- After plan execution, you must execute what is described in the "Test, debug and fix".

## Test, debug and fix

### Unit and integration tests
- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code. Don't stop fixing until all relevant tests in scope pass.

### Validation and Acceptance
- Start app using npm run dev only when validation requires running the app (UI/E2E/manual flow checks).
- Start Inngest when the plan includes background jobs, event-driven sync, or categorization pipelines; otherwise skip it.
- Wait for the server to be "ready".
- With $agent-browser, access the dev server URL only when browser-based validation is part of the approved plan.
- You have access to database with $neon at your disposal, use if necessary.
- Execute all Validation and Acceptance checks defined in the plan provided by the user.
- Use logs to identify failures and fix the code. Don't stop fixing until:
  - All relevant tests in scope pass.
  - Acceptance criteria defined in the plan provided by the user are satisfied.
