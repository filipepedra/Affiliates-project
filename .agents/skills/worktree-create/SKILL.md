---
name: worktree-create
description: Create a new git worktree with required issue context, prepare its environment, open a dedicated cmux workspace, start lazygit in a second terminal tab, and open the issue in a browser surface.
metadata:
  short-description: (NAME, [BASE_BRANCH], ISSUE) Create a new worktree, open cmux workspace, start lazygit in a new tab, and open issue in browser
---

# Create Worktree

## Expected input

- <NAME>: worktree name
- <BASE_BRANCH>: optional base branch (default: `main`)
- <ISSUE>: required issue reference (`123` or `#123`)

Preferred activation order:

```bash
worktree-create <NAME> [BASE_BRANCH] <ISSUE>
```

## Objective

Create a new worktree from a chosen base branch, prepare the environment (push the branch, run root and mobile dependency installs, copy `.env`, bootstrap local Prisma schema when applicable, and provision `apps/mobile/.env` for device testing), and open a dedicated `cmux` workspace already pointed at the new worktree with a second terminal tab running `lazygit`.

## Instructions

### 1) Resolve required issue input

- `issue` is mandatory for this skill.
- Accept only these formats: `<number>` or `#<number>`.
- Normalize to `ISSUE_NUMBER` by stripping the optional leading `#`.
- Validate `ISSUE_NUMBER` is numeric.
- Parse activation args with this priority:
  - 3 args: `<NAME> <BASE_BRANCH> <ISSUE>`
  - 2 args: `<NAME> <VALUE>`
    - if `<VALUE>` matches `^#?[0-9]+$`, treat as `<ISSUE>` and use default `BASE_BRANCH=main`
    - otherwise treat as `<BASE_BRANCH>` and trigger the missing-issue question flow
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

- If `issue` is missing when the skill is activated, ask in plain text if they already have an issue or want to create a new one.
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

- Run the script. The script creates the worktree, pushes the branch, installs dependencies, copies `.env`, and bootstraps mobile setup.

```bash
  .agents/skills/worktree-create/scripts/worktree-create.sh <NAME> <BASE_BRANCH>
```

- Treat the run as successful only after the script prints `Worktree created at ...`.
- Parse and store `WORKTREE_PATH` from the exact `Worktree created at <absolute-path>` line before continuing.
- Mobile bootstrap is mandatory inside the script and must happen after root install + root `.env` copy:
  - Run `npm ci`; if it fails, retry with `npm install --legacy-peer-deps`.
  - Run `npm --prefix apps/mobile ci`.
  - If `npm ci` fails, retry with `npm --prefix apps/mobile ci --legacy-peer-deps`.
  - If `npm ci` still fails (for example lockfile out of sync), retry with `npm --prefix apps/mobile install --legacy-peer-deps`.
  - Run local database bootstrap when `DATABASE_URL` points to local infrastructure (`localhost`, `127.0.0.1`, `postgres`, or `db`):
    - `npx prisma migrate deploy`
    - if it fails, retry with `npx prisma db push`
    - if both fail, mark setup as failed and report clear error.
  - Write `apps/mobile/.env` with this exact contract:
    - `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` from root `.env` key `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`.
    - `EXPO_PUBLIC_APP_PROFILE=development`.
    - `EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT=http://<LAN_IP>:3000` (fall back to `http://localhost:3000` only when LAN IP cannot be detected).
- Non-blocking warning policy for mobile bootstrap:
  - If `apps/mobile` is missing, emit a warning and continue.
  - If root `.env` is missing or `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is missing/empty, emit a warning and continue (do not fail worktree creation).
  - If `DATABASE_URL` is missing/empty, emit a warning and continue.
  - If root `.env` contains `APP_BASE_URL` or `NEXT_PUBLIC_APP_URL` pointing to a host different from localhost/LAN IP, emit a warning (can break local mobile bridge by redirecting to another origin).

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

### 5) Local mobile run readiness check (mandatory)

- Required prerequisites before starting:
  - `cmux` installed and available in `PATH`.
  - `lazygit` installed and available in `PATH`.
- From `<WORKTREE_PATH>`, run these checks in dedicated surfaces (do not block one command behind another):
  - Web surface: `npm run dev -- --hostname 0.0.0.0 --port 3000`
  - Expo surface: `npm --prefix apps/mobile run start -- --lan --clear`
  - Inngest surface: `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`
- If Expo asks for tunnel package install (`@expo/ngrok`) and the user did not request tunnel mode, keep LAN mode and do not block setup on tunnel prompts.
- Validate readiness evidence:
  - Next.js shows `Ready` on port 3000.
  - Expo prints `Metro waiting on exp://<LAN_IP>:8081`.
  - Inngest dev shows server online on port 8288 and successful `PUT /api/inngest` handshakes.
  - On login attempt, Next.js logs should include `POST /api/mobile/session/bridge 200`.
- If app opens but login stays on white screen, report these diagnostics:
  - `apps/mobile/.env` uses LAN URL (not localhost).
  - phone and workstation are on same network and `http://<LAN_IP>:3000` opens on phone browser.
  - no conflicting `APP_BASE_URL`/`NEXT_PUBLIC_APP_URL` forcing another origin.
  - whether Next.js receives `GET /mobile-bridge` after bridge POSTs (absence suggests wrong origin/webview target).

### 6) Open the issue URL in browser only when requested

- Do not open the issue by default.
- Open `ISSUE_URL` only when the user explicitly asks for browser surface navigation.
- When requested, use the `cmux-browser` skill and open `ISSUE_URL` in `<workspace-ref>`:

```bash
  cmux --json browser open "<ISSUE_URL>" --workspace <workspace-ref>
```

- Capture the returned browser surface ref (for example `surface:27`) and verify navigation:

```bash
  cmux browser <browser-surface-ref> wait --load-state complete
```

- If browser open/navigation fails, report the failure clearly and include both `<workspace-ref>` and `<ISSUE_URL>`.

## Output Rules

- Return only these lines (no extra text, no logs):
- `Worktree created at <WORKTREE_PATH>`
- `Cmux workspace created/renamed: <workspace-ref> (<WORKTREE_NAME>)`
- `Mobile bootstrap: ok (web: http://<LAN_IP>:3000, expo: exp://<LAN_IP>:8081, inngest: http://127.0.0.1:8288)` or `Mobile bootstrap: warning (<short-reason>)`
- Include `Issue opened in browser: <ISSUE_URL> (<browser-surface-ref>)` only when step 6 was explicitly requested.
