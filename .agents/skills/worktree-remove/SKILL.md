---
name: worktree-remove
description: Remove a git worktree, delete its local branch, and close a matching cmux workspace when present. Trigger when the user asks to remove/delete a worktree and its branch.
metadata:
  short-description: (NAME) Remove a worktree and close its cmux workspace if present
---

# Remove Worktree

## Expected input

- <NAME>: worktree name

## Objective

Remove the worktree, delete its local branch, and close any `cmux` workspace whose name matches the worktree.

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).
- Resolve the target worktree path the same way as the script: find the `main` worktree first, then derive the worktree root from it. Do not assume the target is literally `../worktrees/<NAME>` from the current checkout.
- Ensure the resolved worktree path for `<NAME>` exists.
- Ensure the current working tree is not the one being removed.

### 2) Remove the worktree and branch

- Run the script. The script removes the worktree and deletes the local branch.

```bash
  .agents/skills/worktree-remove/scripts/worktree-remove.sh <NAME>
```

### 3) Remove the matching `cmux` workspace when present

- Use the `cmux` skill workflow after the script succeeds.
- Inspect existing workspaces:

```bash
  cmux list-workspaces
```

- Match the row whose workspace name equals `<NAME>` and capture its workspace ref from that row.
- If there is a workspace named `<NAME>`, close it:

```bash
  cmux close-workspace --workspace <workspace-ref>
```

- If no workspace named `<NAME>` exists, report that no `cmux` cleanup was needed.

## Output Rules

- Print the script output verbatim.
- Then report whether a `cmux` workspace named `<NAME>` was found and removed immediately on the next line (no blank line in between), using one of these formats:
- `Cmux workspace '<NAME>' closed (<workspace-ref>)`
- `No cmux workspace named '<NAME>' found`
