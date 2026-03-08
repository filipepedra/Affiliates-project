---
name: worktree-remove
description: Remove a git worktree and delete its local branch. Trigger when the user asks to remove/delete a worktree and its branch.
metadata:
  short-description: (NAME) Remove a worktree
---

# Remove Worktree

## Expected input

- <NAME>: worktree name

## Objective

Remove the worktree and delete its local branch.

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).
- Ensure the worktree path `../worktrees/<NAME>` exists.
- Ensure the current working tree is not the one being removed.

### 2) Remove the worktree and branch

- Run the script. The script runs: removes the worktree and deletes the local branch.
```bash
  .agents/skills/worktree-remove/scripts/worktree-remove.sh <NAME>
```

## Output Rules

- Print the script output verbatim.
