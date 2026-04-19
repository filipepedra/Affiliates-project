# Agents

## Intro

The `.agents` folder contains repository-local agent assets for Teller.
Use it as the entrypoint for local skills, disabled skills, and saved plans.

## Root files

- `plans/`: saved implementation plans and working notes.
- `skills/`: folder with Teller custom skills.
- `skills-disabled/`: disabled skills kept out of Codex discovery.

## How to configure Codex on your computer

The shared Codex config template for this repo lives at `.codex/config/config.toml`.

1. Copy `.codex/config/config.toml` to `~/.codex/config.toml`.
2. Update the directory paths in `~/.codex/config.toml`.
3. Restart Codex.

Project-scoped custom subagents also live in `.codex/agents/` and are shared through the repository. Keep the project trusted so Codex can load project-scoped configuration and agent files.

## How to use skills

Press `$`, type the skill name, and press Enter.

## How to disable skills (persistent)

Codex reloads skills on startup, so disabling in the UI is session-only. To disable a skill permanently:

1. Move it from `skills/` to `skills-disabled/`.
2. Restart Codex.

### Skill list

- `agent-browser` — Automates browser interactions for web testing, form filling, screenshots, and data extraction. Use when the user needs to navigate websites, interact with web pages, fill forms, take screenshots, test web applications, or extract information from web pages.
- `browser-test` — Start the local Teller app stack in one flow: run Next.js dev server, start Inngest worker, and open `/demo-login` in agent-browser.
- `bug-investigation` — Investigate software bugs and produce a concise diagnosis with possible root causes.
- `code-disabled` — Disable code generation during technical discussions and conceptual Q&A.
- `clarify-questions` — If needed, AI ask question to clarify task requirements before implementing. Do not use automatically, only when invoked explicitly.
- `code-quality` — Run code quality checks and fix issues. Activates when the user wants to improve code quality.
- `commit` — Commit changes.
- `context7` — Retrieve up-to-date documentation for libraries and frameworks via Context7.
- `custom-agent` — Create and install Codex custom agent roles and validate their config.
- `doc-create` — (folder?, filename, context) Create documentation in Markdown.
- `epic` — Plan and orchestrate an epic as a parent issue with child issues, explicit dependency mapping, and a Mermaid blocker diagram.
- `frontend-code` — Implement and adjust frontend code following project UI conventions.
- `frontend-design` — Create distinctive, production-grade frontend interfaces with high design quality and a deliberate visual direction.
- `issue` — Create, edit, and fetch Github issues using the Github CLI. Use when the user asks to create Github issues for the Teller project, set title/labels, edit issue title/labels/body or fetch.
- `mermaid-diagram` — Create Mermaid diagrams, open them in Mermaid Live through cmux-browser, and retry until the render succeeds without syntax errors.
- `neon` — Instructions to use Neon CLI for database tasks.
- `plan-execute` — Execute approved implementation plans for coding agents.
- `pr-comment-analysis` — (comments) Analyze PR review comments and suggest fixes.
- `pr-merge` — Merge a GitHub pull request from the current branch and clean up the remote branch.
- `pr-open` — (title, issue) Open or update a pull request with a changes summary.
- `pr-review-fix` — Automate pull request review handling reviewer-by-reviewer and apply safe fixes.
- `rebase-main` — Rebase the current branch onto latest `main` with safe push confirmation.
- `security-check` — Codebase security check.
- `spec-create` — Co-create and refine technical or product specifications through collaborative discussion without generating code.
- `subagent-plan-execute` — Execute approved implementation plans through a subagent-oriented workflow.
- `subagent-pr-review-fix` — Run PR review-fix flows through a subagent lane and consolidate the reviewer results.
- `vercel-cli` — Deploy, manage, and develop projects on Vercel from the command line.
- `worktree-create` — Create a new git worktree from a chosen base branch, prepare it, and open a dedicated `cmux` workspace for it. Trigger when the user asks to create a new worktree.
- `worktree-list` — List git worktrees exactly as `git worktree list` prints them. Trigger when the user asks to list worktrees.
- `worktree-remove` — Remove a git worktree, delete its local branch, and close a matching `cmux` workspace when present. Trigger when the user asks to remove/delete a worktree and its branch.

## Shared custom subagents

Project-scoped custom subagents live in `.codex/agents/` and are shared through the repository.

- `plan_executor` — Shared project-scoped execution agent used by `$subagent-plan-execute`.
- `pr_review_fixer` — Shared project-scoped PR review-fix agent used by `$subagent-pr-review-fix`.

### Disabled skills

- `figma` — Implement UI from Figma designs in code.
- `local-branch-remove` — Safely delete one or more local git branches using non-force deletion.
- `paper` — Short alias for Paper MCP operations (implement layouts in code, create/adjust canvas nodes, and inspect structure).

## Maintenance tips

- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.
- Keep this file aligned with repo-local skill moves and lifecycle changes; `.agents/README.md` is now the discoverability document for repo-local skills.
