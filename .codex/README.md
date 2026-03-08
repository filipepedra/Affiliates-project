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
- `code-disabled` — Disable code generation during technical discussions and conceptual Q&A.
- `clarify-questions` — If needed, AI ask question to clarify task requirements before implementing. Do not use automatically, only when invoked explicitly.
- `code-quality` — Run code quality checks and fix issues. Activates when the user wants to improve code quality.
- `commit` — Commit changes.
- `context7` — Retrieve up-to-date documentation for libraries and frameworks via Context7.
- `custom-agent` — Create and install Codex custom agent roles and validate their config.
- `doc-create` — (folder?, filename, context) Create documentation in Markdown.
- `figma` — Implement UI from Figma designs in code. Use when the task asks to build screens or components based on Figma files, translating layout, typography, spacing, colors, variants, and motion into the project’s frontend.
- `frontend-code` — Implement and adjust frontend code following project UI conventions.
- `frontend-design` — Create distinctive, production-grade frontend interfaces with high design quality and a deliberate visual direction.
- `issue` — Create, edit, and fetch Github issues using the Github CLI. Use when the user asks to create Github issues for the Teller project, set title/labels, edit issue title/labels/body or fetch.
- `local-branch-remove` — Safely delete one or more local git branches using non-force deletion.
- `neon` — Instructions to use Neon CLI for database tasks.
- `plan-execute` — Execute approved implementation plans for coding agents.
- `pr-comment-analysis` — (comments) Analyze PR review comments and suggest fixes.
- `pr-merge` — Merge a GitHub pull request from the current branch and clean up the remote branch.
- `pr-open` — (title, issue) Open or update a pull request with a changes summary.
- `pr-review-fix` — Automate pull request review handling reviewer-by-reviewer and apply safe fixes.
- `rebase-main` — Rebase the current branch onto latest `main` with safe push confirmation.
- `security-check` — Codebase security check.
- `vercel-cli` — Deploy, manage, and develop projects on Vercel from the command line.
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
