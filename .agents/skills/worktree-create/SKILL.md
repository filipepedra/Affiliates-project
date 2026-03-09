---
name: worktree-create
description: Create a new git worktree from a chosen base branch and prepare its environment. Trigger when the user asks to create a new worktree.
metadata:
  short-description: (NAME, BASE_BRANCH) Create a new worktree
---

# Create Worktree

## Expected input

- <NAME>: worktree name

## Objective

Create a new worktree from a chosen base branch and prepare the environment (push the branch, npm ci, and copy .env).

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).
- Ensure a worktree for the base branch exists (the script auto-detects it).
- Ensure the path `../worktrees/<NAME>` does not exist.
- Ensure the local branch `<NAME>` does not already exist.

### 2) Create and prepare the worktree

- Run the script. The script runs: creates the worktree, pushes the branch, installs dependencies, and copies `.env`.
```bash
  .agents/skills/worktree-create/scripts/worktree-create.sh <NAME> <BASE_BRANCH>
```

## Output Rules

- Print the script output verbatim.
