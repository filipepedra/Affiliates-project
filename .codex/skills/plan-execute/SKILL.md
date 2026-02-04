---
name: plan-execute
description: Load a plan from Github Issues and execute it. Use when the user asks to execute or continue a plan stored in a Github issue.
metadata:
  short-description: (ISSUE_NUMBER) Execute a plan from Github Issues
---

# Plan execute

## Expected input
- <ISSUE_NUMBER>: Github issue number.

## Objective
Load a plan from Github Issues and execute it

## General guidelines
- Suggest ideas, improvements, and alternatives when helpful.
- Help evolve the plan to better reflect reality as work progresses.
- Use the update_plan tool to track execution and set the plan steps. Be specific in the steps so the user understands what you are doing.
- Update the plan continuously as implementation and testing progresses.

## Instructions

### 1. Fetch the plan

- Fetch the plan in the body of the issue <ISSUE_NUMBER> using $issue.
- Save it in .agents/plans/<worktree_name>.md.
- If the issue does not contain a plan, tell user and ask to provide the correct issue number before proceeding.

### 2. Execute the plan

- Use the plan as guidance, not as strict law.
- Refer to phases and steps when useful.
- If there are Figma links in the plan, use $figma to check each detail and implement it as closely as possible.
 
### 3. Test, debug and fix

#### Unit and integration tests
- Run all unit and integration tests included in the plan.
- Use logs to identify failures and fix the code.

#### E2E tests
- Start app using npm run dev.
- Wait for the server to be "ready".
- With $agent-browser, access the dev server URL at the port provided in npm run dev.
- Run all E2E tests included in the plan. 
- Use logs to identify failures and fix the code.
- You have access to database with $neon (developer-branch) ats your disposal, use if necessary.

**Don't stop fixing until**
- All tests pass.
- Acceptance criteria is satisfied.
