---
name: plan-write
description: Add additional planning rules for coding agents. Use when the agent is in Plan mode
---

# Plan Write

## General guidelines

- In Plan mode, generate the plan as described in your agent harness, additionally include required sections from the template below.
- Optional sections may be omitted when not applicable.
- Use the required headings exactly as written in the template below.
- Do not create equivalent duplicate sections with different names.
- Write plans in English.

## Template

```md
## Product Analytics

Optional section.
List events to be added or updated. For each event, include name and properties.

- Event: …
  Properties: …

## Logs

Define what should be captured in Sentry vs. internal logs. Focus on intent (error class / visibility), not full payload details.

- Sentry: …
- Logs: …

## UI Reference

Optional section.
List all Figma links referenced while drafting this plan, each with a one-line explanation.

- Link: …
  Note: …

## Documentation

Optional section.
List all documentation to be created and/or updated.

## Tests

List automated tests to add or update (unit/integration).

## Validation and Acceptance

Describe how to start or exercise the system and what to observe. Phrase acceptance as behavior, with specific inputs and outputs. If tests are involved, say: "run <project’s test command> and expect <N> passed; the new test <name> fails before the change and passes after".
```
