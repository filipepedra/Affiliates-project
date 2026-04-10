---
name: local-branch-remove
description: Safely delete one or more local git branches using non-force delete (`git branch -d`). Use when the user asks to delete branches and wants only merged branches to be removable.
---

# Local Branch Remove

## Objective

Delete one or more local branches with safe deletion only.

## Expected input

- <BRANCH_NAMES>: Name of the branches to be deleted.

## Instructions

### 1. Parse Targets

- Extract target branch names from the user message.
- If no branch name is provided, ask which branch(es) to delete and wait.
- Normalize separators (spaces, commas, and newlines).
- Deduplicate while preserving order.
- If empty after parsing, ask for branch names and stop.

### 2. Pre-Checks

- Get current branch name.
- For each target:
  - Confirm the branch exists locally.
  - Reject deletion of the current checked-out branch.
- If any target is invalid, report invalid targets and stop before deleting anything.

### 3. Execute Safe Deletion

- Delete each valid target with `git branch -d <branch>`.
- Never use `-D`.
- Keep per-branch outcomes (deleted, not merged, not found, protected/current).

### 4. Report

Return a concise result with:

- requested branches
- deleted branches
- not deleted branches with reason (for example: not merged)

## Execution Rules

- Operate on local branches only.
- Reject remote branch targets (for example `origin/main`) and do not run `git push --delete`.
- Do not force-delete branches.
- If a branch is not fully merged, keep it and report Git's reason.
