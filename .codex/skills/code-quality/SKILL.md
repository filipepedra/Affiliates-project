---
name: code-quality
description: Run code quality checks and fix issues. Activates when the user wants to improve code quality.
metadata:
  short-description: Fix code quality issues
---

# Code Quality

## Objective
Run code quality checks and fix issues.

## Instructions

### Detect code changes

1. Fetch base ref:
   - `git fetch origin`
2. Compare changes:
   - If working tree is clean:
     - `git diff --name-status origin/main...HEAD`
   - If working tree has uncommitted changes, include local changes too:
     - `git diff --name-status`
     - `git diff --name-status origin/main...HEAD`

### Conditional rules

1. **No code changes** (docs, copy, comments, assets only):
   - Do not run checks; report that no checks were required.

2. **Code changes in `.ts/.tsx/.js/.jsx` or lint/format config files**:
   - Run: `npm run lint:fix`
   - Run: `npm run format`
   - Keep only the changes that touch files that are already part of the code changes

3. **TypeScript changes** (any `.ts/.tsx` in app code, shared types, or Prisma types):
   - Run: `npx tsc --noEmit`
   - Keep only the changes that touch files that are already part of the code changes

4. **Business logic / validations / serializers / helpers / multi-layer changes**:
   - Run: `npm run test`
   - If any test fails, fix the issues and run the command again. Do not stop until all tests pass.

## Output Rules
- Report which checks ran and why.
- If any check failed, show the failure and fix summary.
