# pi-modes

Switchable agent modes for [pi-coding-agent](https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent). Each mode controls which tools are available and injects a mode-specific system prompt.

Inspired by [opencode modes](https://opencode.ai/docs/modes/).

## Install

```
pi install npm:pi-modes

This repository uses a vendored project-local copy at `.pi/extensions/pi-modes` so the shortcuts can be customized.
```

Or clone into your extensions directory:

```
git clone https://github.com/R-Dson/pi-modes ~/.pi/agent/extensions/pi-modes
```

Or load directly:

```
pi --extension /path/to/pi-modes
```

After installing, enter `/reload` or restart Pi.

## Usage

| Action             | How                                                                  |
| ------------------ | -------------------------------------------------------------------- |
| Switch mode        | `/mode ask`, `/mode edit`, `/mode plan`, `/mode spec`, `/mode debug` |
| Next mode          | `Shift+Tab`                                                          |
| Check current mode | `/mode` (shows active mode and disabled tools)                       |
| Start in a mode    | `pi --extension pi-modes --mode ask`                                 |

## Shipped modes

| Mode    | Tools disabled                   | Purpose                                                            |
| ------- | -------------------------------- | ------------------------------------------------------------------ |
| Default | none                             | Full access (default)                                              |
| Plan    | write, edit, process, todo       | OpenAI-style conversational planning with non-mutating exploration |
| Spec    | write, edit, bash, process, todo | Collaborative spec creation without code editing                   |
| Debug   | write, edit, process, todo       | Bug investigation without code editing                             |
| Ask     | write, edit, bash                | Read-only exploration and questions                                |

## Adding modes

Create a `.md` file in the `modes/` directory. The filename becomes the mode id used with `/mode` and `--mode`.

```markdown
---
name: Debug
color: warning
tools:
  write: false
  edit: false
---

You are in debug mode. Investigate issues by reading code and running
diagnostic commands. Do not make changes.
```

Supported frontmatter:

- `name` -- display name (defaults to filename)
- `color` -- theme color for the chat box label: `accent`, `warning`, `muted`, `success`, `error`, `dim` (defaults to `accent`)
- `thinking` -- optional thinking level to set when switching to the mode: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`
- `tools` -- list of tools to disable, each set to `false`

The body after the second `---` is injected into the system prompt when the mode is active. Leave it empty to skip injection.

## Persistence

Mode selection survives `/reload` and session resume via session state. The `--mode` flag takes priority over persisted state.

Note: each mode switch appends a small entry to the session. This is the standard pattern used by other pi extensions (tools, presets). In very long sessions this adds negligible overhead.

## Spec mode

Spec mode mirrors the `spec-create` skill as a persistent mode: it keeps the conversation focused on co-creating requirements, scope, API contracts, UX flows, edge cases, rollout plans, and acceptance criteria before implementation. It disables code-editing tools, disables `bash`, adds a safety net against tool re-enablement, and uses Pi's `ask_user_question` UI for structured planning choices.

## Debug mode

Debug mode mirrors the `bug-investigation` skill as a persistent mode: it focuses on diagnosing reported bugs, identifying likely root causes, and returning a clear diagnostic summary. It disables code-editing tools and uses the same mutating-bash safety net as Plan mode, so diagnostic commands can run without editing code.

## Plan mode

Plan mode is adapted from OpenAI Codex's conversational Plan Mode. It is meant for explore-first planning, user alignment, and producing one final `<proposed_plan>` block that can be handed to an implementer. It does **not** write `PLAN.md` anymore.

Plan mode uses tool restrictions, prompt enforcement, and a Codex-like reasoning default:

- Plan mode sets the Pi thinking level to `medium` when switching modes, matching Codex's plan-mode reasoning-effort preset where the active model supports it.
- `write`, `edit`, `process`, and `todo` are disabled through `setActiveTools()`.
- A `tool_call` safety net blocks those mutating tools even if another extension re-enables them later, including namespaced tool names and nested parallel tool calls.
- `bash` remains available for non-mutating exploration, tests, builds, and dry-runs.
- Obvious mutating bash commands are blocked, including file writes, dependency installs, fixers/formatters, migrations/codegen, git writes, destructive filesystem commands, service/process mutations, privilege escalation, in-place `sed`/`perl`, and inline scripts that write files.

The mode prompt is injected on every provider request using `before_provider_request` rather than `before_agent_start`, because compaction can happen mid-agentic-loop during multi-turn tool use.

## Caveats

Running alongside other extensions that call `setActiveTools()` (e.g., `tools.ts`, `preset.ts`) may cause conflicts, as both can modify the active tool set independently.
