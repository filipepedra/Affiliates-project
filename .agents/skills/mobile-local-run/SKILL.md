---
name: mobile-local-run
description: Prepare a Teller worktree for Expo local validation and start Next.js + Inngest + Expo (LAN) with readiness evidence.
metadata:
  short-description: (WORKTREE_PATH_OR_NAME) Prepare env/deps and run local mobile stack
---

# Mobile Local Run

## Expected input

- `<WORKTREE_PATH_OR_NAME>`: absolute worktree path or worktree name under the local worktrees root.

Preferred activation order:

```bash
mobile-local-run <WORKTREE_PATH_OR_NAME>
```

## Objective

Prepare a clean worktree for Expo manual validation on a physical device and start the full local stack in one flow: Next.js, Inngest, and Expo in LAN mode.

## Instructions

### 1) Resolve and validate the worktree

- Accept either:
  - Absolute path (for example `/Users/alexaandrepaiva/worktrees/issue-609-mobile`), or
  - Name (for example `issue-609-mobile`) resolved under the local worktrees root.
- Validate the resolved path:
  - Exists.
  - Is a git worktree for this repository.
  - Contains `apps/mobile`.

### 2) Validate runtime prerequisites

- Required commands: `node`, `npm`, `gh`, `curl`, `script`.
- `cmux` is optional and should not be required for this skill.

### 3) Sync environment without leaking secrets

- Ensure `<WORKTREE_PATH>/.env` exists.
- If missing, copy from the canonical root `.env` (prefer the `main` worktree `.env`).
- If the source `.env` is missing, stop with actionable error.
- Report only presence/copy status; never print `.env` values.

### 4) Install deterministic dependencies

- Run `npm ci` in `<WORKTREE_PATH>`.
- Run `npm ci` in `<WORKTREE_PATH>/apps/mobile`.
- Do not add/update packages manually.
- Validate that `expo`, `@clerk/clerk-expo`, and `react-native-webview` are resolvable from `apps/mobile`.

### 5) Start and validate local stack

- Start three long-lived PTY-backed sessions and keep them running:
  - Next.js: `npm run dev` from `<WORKTREE_PATH>`
  - Inngest: `npm run inngest:dev -- -u http://localhost:<port>/api/inngest` from `<WORKTREE_PATH>`
  - Expo: `npm run start -- --lan` from `<WORKTREE_PATH>/apps/mobile`
- Read the selected Next.js port from runtime output (`http://localhost:<port>`).
- Readiness checks:
  - `curl http://localhost:<port>/demo-login` must return `200`.
  - Inngest output must include a registration/connection-ready signal.
  - Expo output must include a startup-ready signal (`Metro waiting on` or equivalent).

### 6) Failure policy

- Never mutate dependency versions or auto-write new Expo env keys.
- If any readiness check fails:
  - Keep started sessions running when possible.
  - Return exact failing check, session IDs, and log paths.

## Output requirements

- Include:
  - Selected port.
  - Three session IDs.
  - Readiness milestones (`env_synced`, `npm_ci_done`, `next_ready`, `inngest_ready`, `expo_ready`, `stack_ready`).
  - Evidence of `/demo-login` HTTP status and startup signals.
  - Step-by-step Expo Go instructions (open Expo Go, scan QR/LAN URL, validate bridge path).
