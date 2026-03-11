---
name: worktree-create
description: Create a new git worktree from a chosen base branch and prepare its environment. Trigger when the user asks to create a new worktree.
metadata:
  short-description: (NAME, BASE_BRANCH) Create a new worktree and open a cmux workspace
---

# Create Worktree

## Expected input

- <NAME>: worktree name

## Objective

Create a new worktree from a chosen base branch, prepare the environment (push the branch, npm ci, and copy `.env`), and open a dedicated `cmux` workspace already pointed at the new worktree.

## Instructions

### 1) Validate the context

- Run inside the correct repository (e.g., teller).
- Ensure a worktree for the base branch exists (the script auto-detects it and derives the real worktree root from there).
- Resolve the target worktree path the same way as the script before validating existence; do not assume the current checkout lives directly beside `../worktrees/`.
- Ensure the resolved worktree path for `<NAME>` does not exist.
- Ensure the local branch `<NAME>` does not already exist.

### 2) Create and prepare the worktree

- Run the script. The script creates the worktree, pushes the branch, installs dependencies, and copies `.env`.

```bash
  .agents/skills/worktree-create/scripts/worktree-create.sh <NAME> <BASE_BRANCH>
```

- Treat the run as successful only after the script prints `Worktree created at ...`.

### 3) Open a dedicated `cmux` workspace for the new worktree

- Use the `cmux` skill workflow after the script succeeds.
- Capture the current workspace ref before creating anything so you can recover from unintended focus changes (for example via `cmux identify --json`).
- Parse `Worktree created at <absolute-path>` from script output and reuse that resolved absolute path as `<WORKTREE_PATH>`.
- Build the `cmux new-workspace` command from `<WORKTREE_PATH>` only, and shell-escape user-derived values before interpolation.
- Create a new workspace whose shell starts inside the resolved worktree, for example with:

```bash
  cmux new-workspace --command "cd <WORKTREE_PATH> && exec zsh -l"
```

- Capture the new workspace ref from `cmux new-workspace` output (for example `OK workspace:14`).
- Rename the new workspace to `<NAME>` using the explicit workspace flag:

```bash
  cmux rename-workspace --workspace <workspace-ref> <NAME>
```

- Do not call `cmux rename-workspace <workspace-ref> <NAME>` without `--workspace`; that renames the current workspace instead of the new one.
- If `cmux new-workspace` auto-focuses the new workspace, immediately restore focus to the original workspace you captured before continuing.
- Do not force any final focus change at the end of the flow. Only correct focus when `cmux new-workspace` unexpectedly steals it.
- Prefer finishing rename, validation, and flash by targeting the new workspace and its terminal surface explicitly with `--workspace` / `--surface`, instead of selecting it again.
- Use `cmux list-pane-surfaces --workspace <workspace-ref>` to resolve the terminal surface for the new workspace before `read-screen` or flash operations.
- Verify the terminal is really inside the target worktree:

```bash
  cmux send --workspace <workspace-ref> --surface <surface-ref> "pwd\n"
  cmux read-screen --workspace <workspace-ref> --surface <surface-ref>
```

- If `pwd` is not the resolved absolute worktree path for `<NAME>`, `cd` into the worktree from that terminal and verify again.
- After confirming `pwd`, clean the terminal screen in the new workspace surface so it starts ready for use (Cmd+K-like effect):

```bash
  cmux send --workspace <workspace-ref> --surface <surface-ref> "printf '\033[3J\033[H\033[2J'\n"
```

- Trigger a flash on the resolved terminal surface so the workspace is easy to find.
- During validation, avoid changing workspace focus by using explicit `--workspace` / `--surface` targeting. Do not force a final workspace selection.
- If any `cmux` step fails after the worktree is created, report the failure clearly and include `<WORKTREE_PATH>` so the programmer can open/manage the workspace manually.

## Output Rules

- Return only these two lines (no extra text, no logs):
- `Worktree created at <WORKTREE_PATH>`
- `Cmux workspace created/renamed: <workspace-ref> (<WORKTREE_NAME>)`
