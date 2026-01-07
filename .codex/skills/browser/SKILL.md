---
name: browser
description: Use Chrome Devtools MCP to test, debug, or reproduce UI bugs in the app, including navigation, login flows, and checking console/network errors.
metadata:
  short-description: (TASK, URL) Chrome Devtools
---

# Browser

## Expected input
- <TASK>: what to do in chrome.
- (optional) <URL>: URL to enter in Chrome to do the task.

## Objective
Test and debug the app with Chrome.

## Instructions
1. Use Chrome Devtools MCP and its tools to execute the <TASK>.
2. If the user didn't provide the <URL> use `http://localhost:3000`.
3. If not signed in: navigate to <URL>/demo-login. To log in, use the credentials from .env `DEMO_LOGIN_EMAIL` and `DEMO_LOGIN_PASSWORD`. Do not print passwords.
4. Run Chrome with `headless: false`.

## Output Rules
- Return a concise summary of:
  - URLs used and key steps executed.
  - observed result vs expected.
  - repro steps (if a bug).
  - relevant console/network errors (sanitized).
- Do not include secrets/credentials/tokens/PII in the output.
- If blocked (e.g., login required), ask for the missing input (url or credentials) instead of guessing.
- If you capture screenshots/recordings via the MCP, mention what you captured and what it shows (don’t embed sensitive data).
