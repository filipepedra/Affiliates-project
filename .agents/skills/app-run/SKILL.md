---
name: app-run
description: >-
  Start the local Teller app stack in one flow: run Next.js dev server with
  npm run dev, start Inngest worker and open the app in cmux-browser on the selected port. Use when
  the user asks to boot local development quickly and wants browser automation
  ready immediately.
---

# App Run

## Overview

Run the full local development startup flow in one command.

## Rules

- The selected app port must be read from Next.js output (`Local: http://localhost:<port>`) and reused in all following steps.
- Persistent mode for this skill is mandatory and means long-lived PTY sessions (`exec_command` + `write_stdin`) for each service.
- Never use `nohup`, `disown`, `setsid`, or relaunch migration patterns to "convert" an already-running service.

## Instructions

The app-run flow must do exactly this:

1. Run `npm run dev` and capture the selected port from the Next.js `Local` URL log line.
2. Run `npx --yes inngest-cli@latest dev -u http://localhost:<port>/api/inngest`.
3. Keep both services in their PTY sessions for the rest of the run; do not switch to `nohup`, `disown`, or other detach mechanisms.
4. Open `http://localhost:<port>` with $cmux-browser.
5. Report success only if `http://localhost:<port>` returns `200`.

### Startup Contract (Strict)

1. Verify readiness with `curl -s -o /dev/null -w '%{http_code}' http://localhost:<port>` and require `200`.
2. If the first launch attempt fails, inspect the PTY output and retry the entire startup sequence once, keeping the same PTY strategy.

## Output Requirements

Report:

- Selected port.
- Whether app server was started.
- Whether Inngest was started.
- cmux browser surface reference.
- Verification evidence (`curl` status code and whether readiness passed).
