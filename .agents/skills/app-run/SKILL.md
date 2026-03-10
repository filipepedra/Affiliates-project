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

## Instructions

The app-run flow must do exactly this:

Port selection must be deterministic: default to port `3000`, and if `3000` is already used by an unrelated process, ask the user which port to use before continuing.

1. Start app server with `npm run dev -- --port <port>` only if the app is not already reachable on that port.
2. Start Inngest with `npx --yes inngest-cli@latest dev -u http://localhost:<port>/api/inngest` only if a matching process is not already running (`--yes` is required so this stays non-interactive in automated skill runs).
3. Open `http://localhost:<port>` with $cmux-browser.
4. Run both services in persistent background mode.
5. Report success only if `http://localhost:<port>` returns `200`.

## Output Requirements

Report:

1. Selected port.
2. Whether app server was reused or started.
3. Whether Inngest was reused or started.
4. cmux browser surface reference.
5. Log file paths when new processes are started.
