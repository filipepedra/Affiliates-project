---
name: rebase-main
description: Update the main branch, rebase the current branch onto main, and optionally publish rewritten history with a safe force push. Use when the user asks to sync their working branch with the latest main without creating a merge commit, and with explicit confirmation before running push --force-with-lease.
---

# Rebase Main

Run this workflow in order and stop at the first error.

## Workflow

1. Record the current branch with `git branch --show-current`.
2. Validate that the current branch is not `main`; if it is, inform the user and stop.
3. Validate whether there are uncommitted local changes with `git status --porcelain`; if there are, ask for confirmation before continuing.
4. Update remote references with `git fetch origin`.
5. Switch to `main` with `git checkout main`.
6. Update `main` with `git pull --ff-only origin main`.
7. Return to the original branch with `git checkout <original-branch>`.
8. Run `git rebase main`.
9. If conflicts happen, pause and guide the user to resolve (`git add ...` and `git rebase --continue`) or abort (`git rebase --abort`). Do not run push while conflicts exist.
10. After rebase completes, ask whether the user wants to run `git push --force-with-lease`.
11. Only run push after explicit user confirmation.

## Expected output

- Report the original branch, `main` pull status, rebase result, and whether push was executed.
- If skipping push, show the suggested command: `git push --force-with-lease`.

## Guardrails

- Never use `git push --force`; use only `git push --force-with-lease`.
- Never run destructive commands without explicit user confirmation.
- Keep communication objective about the next command before running it when risk exists (rebase and force push).
