---
name: pr-comment-fix
description: Apply selected fixes from the most recent pr-comment-analysis output. Use when the user requests commands like "$pr-comment-fix 1,3,4" or asks to execute specific suggested fixes by index from AI PR review comments.
---

# PR Comment Fix

## Objective

Execute only the selected suggested fixes from the latest `pr-comment-analysis` result in the current conversation.

## Expected input

- <FIXES_NUMBERS>: 1-based indices of the comments/fixes listed in the latest `pr-comment-analysis` response.
- Optional per-index custom instructions in the same message, for example:
  - `Do suggested fixes 1,2,3. On 3 add ...`
  - `Do suggested fixes 1,2,3,4. On 2 do everything except ...`

## Instructions

### 1. Resolve Selected Indices

- Parse all integers from the user command.
- Deduplicate while preserving order.
- If no valid index is present:
  - Ask which suggested fix indices should be executed.
  - Wait for user confirmation before doing any code changes.
- When the user gives index-scoped instructions (for example `on 3 ...`, `for 2 ...`, `except in 2 ...`), capture them as overrides for those indices.

### 2. Recover Analysis Context

- Find the most recent `pr-comment-analysis` output in the current thread.
- If no `pr-comment-analysis` output is found:
  - Tell the user the analysis context is missing in this thread.
  - Ask the user to provide the analysis output or run `$pr-comment-analysis` first.
  - Stop and wait before making any code changes.
- Read each item's:
  - comment title
  - analysis
  - suggested fix
- Build a mapping `index -> suggested fix`.
- If any requested index does not exist, report which indices are invalid and stop.

### 3. Convert Fixes into Concrete Changes

For each selected item:

- Identify affected files/functions from the analysis text.
- Merge the base suggested fix with any user override for that same index:
  - `on N add ...`: implement suggested fix `N` plus the extra requirement.
  - `on N do everything except ...`: implement suggested fix `N` minus the excluded part.
  - If override conflicts with the original suggestion, prioritize the user override and keep the safest minimal implementation.
- Implement the requested behavior in code (not only documentation), unless the final instruction for that index is explicitly documentation-only.
- Keep scope tight to selected indices.
- Preserve existing architecture and repository conventions.

### 4. Validate

- Run focused checks first (targeted tests/typecheck for touched files).
- Run broader checks when needed by impact.
- If a check fails, fix and rerun once before reporting.

### 5. Report

Return a compact execution summary with:

- Applied indices
- Files changed
- Validations executed and results
- Any skipped item with reason

## Execution Rules

- Do not re-apply items not selected by index.
- If no indices were provided yet, do not proceed; ask and wait.
- If a selected fix or override is ambiguous, ask clarification questions and wait.
- If a selected fix is contradicted by current code evidence, explain and apply the safest minimal change aligned with the PR intent.
- Prefer concrete code/test changes over broad refactors.
- Keep user-facing copy in Portuguese when adding UI error text, and logs in English.
