---
name: app-run
description: >-
  Start the local Teller app stack in one flow: run Next.js dev server with
  npm run dev, start the pinned Inngest worker and open the app in cmux-browser on the selected port. Use when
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
- Never launch Inngest with `npx --yes ...@latest` or any other floating remote package execution pattern; use the pinned repo script instead.

## Instructions

The app-run flow must do exactly this:

1. Run `npm run dev` in a PTY session and wait for the Next.js `Local` URL log line before continuing.
2. Treat the `Local:` capture as a required readiness milestone: poll PTY output for up to 120 seconds, then abort and report the visible error if the line never appears.
3. After the `Local:` line is present, run `curl -sS --max-time 5 --max-redirs 0 -o /dev/null -w '%{http_code}' http://localhost:<port>` every 5 seconds for up to 60 seconds and require `200` before opening the browser.
4. Run `npm run inngest:dev -- -u http://localhost:<port>/api/inngest` in its own PTY session.
5. Confirm Inngest readiness from PTY output before reporting it as started. Accept explicit success lines such as `Registered`, `Connected`, or equivalent function-registration output; if those do not appear within 60 seconds, report Inngest as not ready.
6. Keep both services in their PTY sessions for the rest of the run; do not switch to `nohup`, `disown`, or other detach mechanisms.
7. Open `http://localhost:<port>` with $cmux-browser only after the app readiness check passes.
8. Report success only if `http://localhost:<port>` returned `200` during the readiness polling step.

### Startup Contract (Strict)

1. Verify app readiness only after the `Local:` line appears, using `curl -sS --max-time 5 --max-redirs 0 -o /dev/null -w '%{http_code}' http://localhost:<port>` every 5 seconds for up to 60 seconds. Require `200`.
2. Apply at most one safe retry to the app readiness polling only when `curl` fails with a transient connection error or non-`200` status and the PTY output does not show a compile error, port conflict, or missing-environment failure. The safe retry is: wait 10 seconds, then repeat the same 60-second readiness polling window once.
3. Do not retry when the PTY output shows a compile error, port conflict, missing env var, or another deterministic startup failure. Abort and report the relevant PTY evidence instead.
4. Do not restart `npm run dev` or Inngest automatically as part of the safe retry path; the retry covers readiness polling only.
5. Treat Inngest as healthy only after its PTY output shows an explicit registration/connection success signal. If startup output shows an error instead, abort and report that error without retrying silently.

## Output Requirements

Report:

- Selected port.
- Whether app server was started.
- Whether Inngest was started.
- cmux browser surface reference.
- Verification evidence (`curl` status code and whether readiness passed).
