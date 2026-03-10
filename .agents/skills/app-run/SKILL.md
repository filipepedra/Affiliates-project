---
name: app-run
description: >-
  Start the local Teller app stack in one flow: run Next.js dev server with
  npm run dev, start Inngest worker only when it is not already running for the
  same app URL, and open the app in cmux-browser on the selected port. Use when
  the user asks to boot local development quickly and wants browser automation
  ready immediately.
---

# App Run

## Overview

Run the full local development startup flow in one command.

## Rules

- Port selection must be deterministic: start with port `3000` and, if it is already used by an unrelated process, keep incrementing (`3001`, `3002`, `3003`, and so on) until the first available port is found.
- Run services in persistent background mode.

## Instructions

The app-run flow must do exactly this:

1. Start app server with `npm run dev -- --port <port>` only if the app is not already reachable on that port.
2. Start Inngest with `npx --yes inngest-cli@latest dev -u http://localhost:<port>/api/inngest` only if a matching process is not already running (`--yes` is required so this stays non-interactive in automated skill runs).
3. Open `http://localhost:<port>` with $cmux-browser.
4. Report success only if `http://localhost:<port>` returns `200`.

## Output Requirements

Report:

- Selected port.
- Whether app server was reused or started.
- Whether Inngest was reused or started.
- cmux browser surface reference.
- Log file paths when new processes are started.
