# Codex

## Intro
The `.codex` folder contains Codex configuration files.

## Root files
- `config/config.toml`: top-level Codex configuration (agent defaults, feature flags and MCPs).
- `skills/`: folder with Teller custom skills.
- `skills-disabled/`: disabled skills kept out of Codex discovery.
- `.codex/karabiner/codex-macros.json`: macro pack to facilitate switching between GPT models.

## How to configure Codex on your computer
1. Copy `.codex/config/config.toml` to `~/codex/config.toml`.
2. Update the directory paths in `~/codex/config.toml`.
3. Restart Codex.

Optional: macOS notifications (helps with agent management)
1. Install `terminal-notifier` (`brew install terminal-notifier`).
2. Enable notifications for `terminal-notifier` in macOS settings (add it to Allowed Apps if Do Not Disturb is enabled).

## Karabiner macro installation
1. Download and install Karabiner Elements.
2. Place `.codex/karabiner/complex_modifications/codex-macros.json` into `~/.config/karabiner/assets/complex_modifications`.
3. Open Karabiner and select **Complex Modifications** → **Add rule**.
4. Under **Codex Macros (Warp only)** click **Enable All**.

## How to use skills
Press `$`, type the skill name, and press Enter.

## How to disable skills (persistent)
Codex reloads skills on startup, so disabling in the UI is session-only. To disable a skill permanently:
1. Move it from `.codex/skills/` to `.codex/skills-disabled/`.
2. Restart Codex.

### Skill list
- `agent-browser` — Automates browser interactions for web testing, form filling, screenshots, and data extraction. Use when the user needs to navigate websites, interact with web pages, fill forms, take screenshots, test web applications, or extract information from web pages.
- `ask` — (question) Ask a question and get a complete answer
- `browser` — Use Chrome Devtools MCP to test, debug, or reproduce UI bugs in the app, including navigation, login flows, and checking console/network errors.
- `clarify-questions` — If needed, AI ask question to clarify task requirements before implementing. Do not use automatically, only when invoked explicitly.
- `code-quality` — Run code quality checks and fix issues. Activates when the user wants to improve code quality.
- `commit` — Commit changes
- `doc-create` — (filename, context) Create documentation in Markdown
- `figma` — Implement UI from Figma designs in code. Use when the task asks to build screens or components based on Figma files, translating layout, typography, spacing, colors, variants, and motion into the project’s frontend.
- `issue` — Create, edit, and fetch Github issues using the Github CLI. Use when the user asks to create Github issues for the Teller project, set title/labels, edit issue title/labels/body or fetch.
- `mermaid-diagram` — (context) Generate or open a mermaid diagram
- `neon` — Instructions to use Neon MCP. Trigger when working on Neon MCP tasks such as connections, commands, or environment descriptions for the Neon database.
- `plan-execute` — Load a plan from Github Issues and execute it. Use when the user asks to execute or continue a plan stored in a Github issue.
- `pr-comment-analysis` — (comments) Analyze PR review comments and suggest fixes
- `pr-open` — (title) Open a pull request with a changes summary
- `security-check` — Codebase security check
- `spec-create` — (feature, description) Create a product specification
- `tests-generate` — Generate tests for all files modified in the branch (relative to origin/main) and any uncommitted changes
- `worktree-create` — Create a new git worktree from origin/main and prepare its environment. Trigger when the user asks to create a new worktree.
- `worktree-list` — List git worktrees and print them as a numbered list. Trigger when the user asks to list worktrees.
- `worktree-remove` — Remove a git worktree and delete its local branch. Trigger when the user asks to remove/delete a worktree and its branch.

## How to use Karabiner macros
Just press the shortcuts listed below.

### Macro list
- ⌘⇧1 → gpt-5.1-codex-mini-medium
- ⌘⇧2 → gpt-5.2-medium
- ⌘⇧3 → gpt-5.2-high
- ⌘⇧4 → gpt-5.2-extra-high

## Maintenance tips
- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.
