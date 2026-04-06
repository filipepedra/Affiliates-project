---
name: worktree-create
description: Create a new git worktree with required issue context, prepare its environment, open a dedicated cmux workspace, start lazygit in a second terminal tab, and open the issue in a browser surface.
metadata:
  short-description: (NAME, [BASE_BRANCH], ISSUE, [--mobile-local-run]) Create a new worktree, open cmux workspace, start lazygit in a new tab, and open issue in browser
---

# Create Worktree

## Expected input

- <NAME>: worktree name
- <BASE_BRANCH>: optional base branch (default: `main`)
- <ISSUE>: required issue reference (`123` or `#123`)
- `--mobile-local-run`: optional tail flag to chain `$mobile-local-run <WORKTREE_PATH>` after successful setup.

Preferred activation order:

```bash
worktree-create <NAME> [BASE_BRANCH] <ISSUE> [--mobile-local-run]
```

## Objective

Create a new worktree from a chosen base branch, prepare the environment (push the branch, npm ci, and copy `.env`), open a dedicated `cmux` workspace named `#<ISSUE_NUMBER> <NAME>` already pointed at the new worktree, open a new terminal tab in that same workspace with `lazygit` running from the worktree directory, and open the issue URL in a browser surface.

## Instructions

### 1) Resolve required issue input

- `issue` is mandatory for this skill.
- Accept only these formats: `<number>` or `#<number>`.
- Normalize to `ISSUE_NUMBER` by stripping the optional leading `#`.
- Validate `ISSUE_NUMBER` is numeric.
- Parse activation args with this priority:
  - Optional tail flag: if the last arg is `--mobile-local-run`, set `RUN_MOBILE_LOCAL=true` and remove that token before parsing the positional arguments below.
  - 3 args: `<NAME> <BASE_BRANCH> <ISSUE>`
  - 2 args: `<NAME> <VALUE>`
    - if `<VALUE>` matches `^#?[0-9]+$`, treat as `<ISSUE>` and use default `BASE_BRANCH=main`
    - otherwise treat as `<BASE_BRANCH>` and trigger the missing-issue question flow
- Issue-only invocation support: when activated with only `<ISSUE>` (for example `$worktree-create #561`), infer `<NAME>` from the issue title using a lowercase hyphenated slug with a maximum of 5 words.
- For inferred names, do not append `ISSUE_NUMBER` to `<NAME>` (use `teste`, not `teste-561`).
- Backward compatibility applies only to the 2-arg legacy shape (`<NAME> <ISSUE>`), which maps to `<NAME> main <ISSUE>`.
- Do not auto-interpret 3 args as legacy order. For 3 args, enforce `<NAME> <BASE_BRANCH> <ISSUE>` to avoid ambiguity.
- Keep a shell-level numeric guard before resolving the issue URL:

```bash
  [[ "$ISSUE_NUMBER" =~ ^[0-9]+$ ]] || { echo "Error: invalid issue number"; exit 1; }
```
- Resolve `ISSUE_URL` with:

```bash
  gh issue view "$ISSUE_NUMBER" --json url --jq .url
```

- Validate `ISSUE_URL` starts with `https://github.com/` before opening it in `cmux` browser.

- If `issue` is missing when the skill is activated, ask the user if they already have an issue or want to create a new one.
- Use `request_user_input` for this first question (recommended option first):
  - `Use existing issue (Recommended)`
  - `Create new issue`
- Reason for this split: the first decision is a bounded branch choice (structured options), while issue capture is unbounded text input and should stay free-form.
- If the user chooses existing issue, do not use `request_user_input` again for issue number capture.
- Ask for the issue reference as a normal free-form text question:
  - `Me passa o número da issue (ex.: 123 ou #123).`
- Accept only `<number>` or `#<number>` and re-ask with the same free-form text prompt if invalid.
- If the user chooses create new issue, activate the `$issue` skill and create the issue with the user before continuing this flow.
- Treat the flow as blocked until `ISSUE_NUMBER` and `ISSUE_URL` are resolved.

### 2) Validate the context

- Run inside the correct repository (e.g., teller).
- Ensure a worktree for the base branch exists (the script auto-detects it and derives the real worktree root from there).
- Resolve the target worktree path the same way as the script before validating existence; do not assume the current checkout lives directly beside `../worktrees/`.
- Ensure the resolved worktree path for `<NAME>` does not exist.
- Ensure the local branch `<NAME>` does not already exist.

### 3) Create and prepare the worktree

- Run the script. The script creates the worktree, pushes the branch, installs dependencies, and copies `.env`.

```bash
  .agents/skills/worktree-create/scripts/worktree-create.sh <NAME> <BASE_BRANCH>
```

- Treat the run as successful only after the script prints `Worktree created at ...`.
- Parse and store `WORKTREE_PATH` from the exact `Worktree created at <absolute-path>` line before continuing.

### 4) Open a dedicated `cmux` workspace for the new worktree

- Use the `cmux` skill workflow after the script succeeds.
- Capture the current workspace ref before creating anything so you can recover from unintended focus changes (for example via `cmux identify --json`).
- Parse `Worktree created at <absolute-path>` from script output and reuse that resolved absolute path as `<WORKTREE_PATH>`.
- Build the `cmux new-workspace` command from `<WORKTREE_PATH>` only, and shell-escape user-derived values before interpolation.
- Create a new workspace whose shell starts inside the resolved worktree, for example with:

```bash
  cmux new-workspace --command "cd <WORKTREE_PATH> && exec zsh -l"
```

- Capture the new workspace ref from `cmux new-workspace` output (for example `OK workspace:14`).
- Build `WORKSPACE_NAME` as `#<ISSUE_NUMBER> <NAME>`.
- Rename the new workspace to `<WORKSPACE_NAME>` using the explicit workspace flag:

```bash
  cmux rename-workspace --workspace <workspace-ref> "<WORKSPACE_NAME>"
```

- Do not call `cmux rename-workspace <workspace-ref> "<WORKSPACE_NAME>"` without `--workspace`; that renames the current workspace instead of the new one.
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
- Retry this correction once; if `pwd` still differs from `<WORKTREE_PATH>`, fail with a clear message including `<WORKTREE_PATH>`.
- After confirming `pwd`, clean the terminal screen in the new workspace surface so it starts ready for use (Cmd+K-like effect):

```bash
  cmux send --workspace <workspace-ref> --surface <surface-ref> "printf '\033[3J\033[H\033[2J'\n"
```

- Trigger a flash on the resolved terminal surface so the workspace is easy to find.
- During validation, avoid changing workspace focus by using explicit `--workspace` / `--surface` targeting. Do not force a final workspace selection.
- If any `cmux` step fails after the worktree is created, report the failure clearly and include `<WORKTREE_PATH>` so the programmer can open/manage the workspace manually.
- After the first terminal surface is validated, create a second terminal tab (surface) in the same workspace and open `lazygit` there:

```bash
  cmux new-surface --type terminal --workspace <workspace-ref>
```

- Capture the returned terminal surface ref as `<lazygit-surface-ref>`.
- Start `lazygit` in the new tab:

```bash
  cmux send --workspace <workspace-ref> --surface <lazygit-surface-ref> "lazygit\n"
```

- After starting `lazygit`, switch focus back to the original terminal tab (`<surface-ref>`) so it remains active:

```bash
  cmux focus-panel --workspace <workspace-ref> --panel <surface-ref>
```

- If `lazygit` tab creation/startup or focus restore fails, report the failure clearly and include `<workspace-ref>`, `<lazygit-surface-ref>` (when available), `<surface-ref>`, and `<WORKTREE_PATH>`.

### 5) Open the issue URL in a browser surface in the new workspace

- Use the `cmux-browser` skill after the workspace is created/renamed.
- Open `ISSUE_URL` in a browser surface explicitly scoped to `<workspace-ref>`:

```bash
  cmux --json browser open "<ISSUE_URL>" --workspace <workspace-ref>
```

- Capture the returned browser surface ref (for example `surface:27`) and also capture `source_pane_ref` from the same JSON response as `<browser-source-pane-ref>`.
- Verify navigation:

```bash
  cmux browser <browser-surface-ref> wait --load-state complete
```

- After browser open succeeds, resize using the source pane so the right issue pane is narrower by default:

```bash
  cmux resize-pane --workspace <workspace-ref> --pane <browser-source-pane-ref> -R --amount 120
```

- The resize is required for this skill default layout. If resize fails, report the failure clearly and include `<workspace-ref>`, `<browser-source-pane-ref>`, and `<ISSUE_URL>`.
- If browser open/navigation fails, report the failure clearly and include both `<workspace-ref>` and `<ISSUE_URL>`.

### 6) Optional chain: run mobile local stack

- If `RUN_MOBILE_LOCAL=true`:
  - Keep the current worktree-create flow unchanged.
  - After the three default success lines are emitted, chain:

```bash
$mobile-local-run <WORKTREE_PATH>
```

  - Reuse the exact `<WORKTREE_PATH>` parsed from `Worktree created at <absolute-path>`.
  - If the chained step fails, report the failure and include `<WORKTREE_PATH>` so manual retry is straightforward.

## Output Rules

- Default (flag absent): return only these three lines (no extra text, no logs):
- `Worktree created at <WORKTREE_PATH>`
- `Cmux workspace created/renamed: <workspace-ref> (<WORKSPACE_NAME>)`
- `Issue opened in browser: <ISSUE_URL> (<browser-surface-ref>)`
- With `--mobile-local-run`: print the same three lines first, then append the `$mobile-local-run` output block.
