---
name: plan-execute
description: Execute user-provided plan. Use when the user wants to execute a provided plan.
---

# Plan Execute

## General guidelines

- Suggest pragmatic improvements when they reduce risk, complexity, or ambiguity.
- Treat the user-provided plan as the source of intent and outcomes; adapt implementation details when needed and document meaningful deviations in the final report.
- If there are Figma links in the plan, use $figma to check each detail and implement it as closely as possible.
- If there is frontend code in the plan use $frontend-code.
- After plan execution, you must execute what is described in the "Test, debug and fix".

## Test, debug and fix

### Unit and integration tests

- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code. Don't stop fixing until all relevant tests in scope pass.

### Validation and acceptance

- When browser-based validation is part of the user-provided plan, execute it entirely with $browser-test (including app bootstrap, authentication via `/demo-login`, and the plan's route-specific checks).
- When validation does not require browser interaction, start only the local services required by the plan (for example app server, Inngest worker, or database dependencies) and validate with the plan's specified non-browser checks.
- You have access to database with $neon at your disposal, use if necessary.
- Execute all Validation and Acceptance checks defined in the user-provided plan.
- Use logs to identify failures and fix the code. Don't stop fixing until:
  - All relevant tests in scope pass.
  - Acceptance criteria defined in the user-provided plan are satisfied.
