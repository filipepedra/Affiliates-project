---
name: worktree-list
description: List git worktrees and print them as a numbered list. Trigger when the user asks to list worktrees.
metadata:
  short-description: List worktrees
---

# Worktree List

## Expected input

- No arguments

## Objective

List existing git worktrees as a numbered list.

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).

### 2) List worktrees

- Run the script. The script runs: `git worktree list --porcelain` and formats the output.
```bash
.codex/skills/worktree-list/scripts/worktree-list.sh
```

## Output Rules

- Print the script output verbatim.
