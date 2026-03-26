---
name: rebase-main
description: Rebase origin/main onto current branch. Use when the user asks to rebase their working branch with the latest main.
---

# Rebase Main

Run this workflow in order and stop at the first error.

## Workflow

1. Record the current branch with `git branch --show-current`.
2. Validate that the current branch is not `main`; if it is, inform the user and stop.
3. Validate whether there are uncommitted local changes with `git status --porcelain`; if there are, inform the user and stop.
4. Update remote references with `git fetch origin`.
5. Keep the current branch checked out and run `git rebase origin/main`.
6. If conflicts happen, pause and guide the user to resolve (`git add ...` and `git rebase --continue`) or abort (`git rebase --abort`). Do not run push while conflicts exist.
7. After rebase completes, ask whether the user wants to run `git push --force-with-lease`.
8. Only run push after explicit user confirmation.

## Expected output

- Report the original branch, fetch status, rebase result against `origin/main`, and whether push was executed.
- If skipping push, show the suggested command: `git push --force-with-lease`.

## Guardrails

- Never use `git push --force`; use only `git push --force-with-lease`.
- Never run destructive commands without explicit user confirmation.
- Keep communication objective about the next command before running it when risk exists (rebase and force push).
