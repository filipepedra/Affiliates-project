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

| Action             | How                                                                     |
| ------------------ | ----------------------------------------------------------------------- |
| Switch mode        | `/mode ask`, `/mode default`, `/mode plan`, `/mode spec`, `/mode debug` |
| Next mode          | `Shift+Tab`                                                             |
| Check current mode | `/mode` (shows active mode and disabled tools)                          |
| Start in a mode    | `pi --extension pi-modes --mode ask`                                    |

## Shipped modes

| Mode    | Tools disabled     | Purpose                                                            |
| ------- | ------------------ | ------------------------------------------------------------------ |
| Default | none               | Full access (default)                                              |
| Plan    | write, edit, Agent | OpenAI-style conversational planning with non-mutating exploration |
| Spec    | write, edit, Agent | Collaborative spec creation without code editing                   |
| Debug   | write, edit, Agent | Bug investigation without code editing                             |
| Ask     | write, edit, Agent | Read-only exploration and questions                                |

## Adding modes

Create a `.md` file in the `modes/` directory. The filename becomes the mode id used with `/mode` and `--mode`.

```markdown
---
name: Debug
color: warning
tools:
  write: false
  edit: false
allowedCommandRoots:
  - gh
  - neon
  - vercel
---

You are in debug mode. Investigate issues by reading code and running
diagnostic commands. Do not make changes.
```

Supported frontmatter:

- `name` -- display name (defaults to filename)
- `color` -- theme color for the chat box label: `accent`, `warning`, `muted`, `success`, `error`, `dim` (defaults to `accent`)
- `thinking` -- optional thinking level to set when switching to the mode: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`
- `tools` -- list of tools to disable, each set to `false`
- `allowedCommandRoots` -- optional list of external CLI command roots that may bypass the mutating-command regex in this mode, while still rejecting unsafe shell syntax such as unquoted chaining, redirection, pipes, command substitution, and unterminated quotes

The body after the second `---` is injected into the system prompt when the mode is active. Leave it empty to skip injection. Frontmatter-derived mode configuration, such as `allowedCommandRoots`, is also included in the hidden mode instruction so the agent knows which exceptions are available.

## Persistence

Mode selection survives `/reload` and session resume via session state. The `--mode` flag takes priority over persisted state.

Note: each mode switch appends a small entry to the session. This is the standard pattern used by other pi extensions (tools, presets). In very long sessions this adds negligible overhead.

## Spec mode

Spec mode mirrors the `spec-create` skill as a persistent mode: it keeps the conversation focused on co-creating requirements, scope, API contracts, UX flows, edge cases, rollout plans, and acceptance criteria before implementation. It disables code-editing tools and delegation tools, adds a safety net against mutating bash commands and tool re-enablement, and uses Pi's `ask_user_question` UI for structured planning choices.

## Debug mode

Debug mode mirrors the `bug-investigation` skill as a persistent mode: it focuses on diagnosing reported bugs, identifying likely root causes, and returning a clear diagnostic summary. It disables code-editing tools and uses the same mutating-bash safety net as Plan mode, so diagnostic commands can run without editing code.

## Plan mode

Plan mode is adapted from OpenAI Codex's conversational Plan Mode. It is meant for explore-first planning, user alignment, and producing one final Markdown plan that can be handed to an implementer. It does **not** write `PLAN.md` anymore.

Non-default modes use tool restrictions and prompt enforcement:

- `write`, `edit`, and `Agent` are disabled through `setActiveTools()`.
- A `tool_call` safety net blocks mutating tools even if another extension re-enables them later, including namespaced tool names and nested parallel tool calls.
- `bash` remains available for non-mutating exploration, tests, builds, and dry-runs. `process` remains available only for read-only process inspection actions (`list`, `output`, `logs`).
- The shipped non-default modes allowlist `gh`, `neon`, and `vercel` via `allowedCommandRoots`, so agents can save specs/issues, inspect or operate Neon, and run Vercel workflows when requested without switching to Default mode.
- Obvious mutating `bash` commands and mutating `process` actions are blocked in every non-default mode, including file writes, dependency installs, fixers/formatters, migrations/codegen, git writes, destructive filesystem commands, process/service mutations, privilege escalation, in-place `sed`/`perl`, and inline scripts that write files. Allowlisted external CLI commands must be configured in the active mode's `allowedCommandRoots`, invoked as the command root through `bash`, and still cannot use unquoted shell chaining, redirection, pipes, command substitution, or unterminated quotes to bypass the safety net.

The mode prompt is injected as a hidden `<collaboration_mode>` message when the active mode changes, using `before_agent_start`, so mode changes stay in conversation history without re-sending the prompt on every provider request.

## Caveats

Running alongside other extensions that call `setActiveTools()` (e.g., `tools.ts`, `preset.ts`) may cause conflicts, as both can modify the active tool set independently.
