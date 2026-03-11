---
name: worktree-list
description: List git worktrees exactly as `git worktree list` prints them. Trigger when the user asks to list worktrees.
metadata:
  short-description: List worktrees
---

# Worktree List

## Expected input

- No arguments

## Objective

List existing git worktrees exactly as `git worktree list` prints them.

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).

### 2) List worktrees

- Run the script. The script runs `git worktree list` and prints the output verbatim.

```bash
.agents/skills/worktree-list/scripts/worktree-list.sh
```

## Output Rules

- Print the script output verbatim.
