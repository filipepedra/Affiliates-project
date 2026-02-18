---
name: plan-execute
description: Execute approved implementation plans for coding agents. Use when the user wants to implement a plan.
---

## Plan execution

- Suggest pragmatic improvements when they reduce risk, complexity, or ambiguity.
- Treat the approved plan as the source of intent and outcomes; adapt implementation details when needed and document meaningful deviations in the final report.
- If there are Figma links in the plan, use $figma to check each detail and implement it as closely as possible.
- If there is frontend code in the plan, follow the `## Generating frontend code` section rules.

### Test, debug and fix

#### Unit and integration tests
- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code.

#### E2E tests
- Apply E2E steps only when E2E validation is part of the plan scope.
- Start app using npm run dev.
- Start Inngest if needed.
- Wait for the server to be "ready".
- With $agent-browser, access the dev server URL at the port provided in npm run dev.
- Run all E2E tests included in the plan.
- Use logs to identify failures and fix the code.
- You have access to database with $neon (developer-branch) at your disposal, use if necessary.

**Don't stop fixing until**
- All relevant tests in scope pass.
- Acceptance criteria are satisfied.
