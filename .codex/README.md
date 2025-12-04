# .codex directory

This folder contains Codex-specific configuration, safety policies, and prompt templates used by the assistants in this repo. Each file is intended to be read by agents at runtime—keep them concise and up to date.

## Root files
- `config.toml`: Top-level Codex configuration (agent defaults, feature flags, and environment hooks).

## Policy
- `policy/git-safe.codexpolicy`: Command-allowlist and prompt rules for git usage. Protects against destructive actions while allowing common read/switch commands.

## Prompts
- `prompts/ask-mode.md`: Prompt for the agent to ask the user clarifying questions.
- `prompts/plan-mode.md`: Prompt for creating a plan collaboratively with the agent.
- `prompts/pr-open.md`: Prompt for opening a pull request using the current branch.
- `prompts/pr-comment-review.md`: Guide for reviewing PR comments in order and responding in a structured way.
- `prompts/commit.md`: Prompt for drafting a commit message, making the commit, and, if the user agrees, pushing it.
- `prompts/generate-tests.md`: Instructions for generating or updating automated tests.
- `prompts/security-check.md`: Security-focused review checklist for changes.

## Maintenance tips
- Update policies first when adjusting allowed commands; keep destructive actions gated behind prompts.
- When adding new prompts, name them by task and keep the scope narrow to avoid overlap.
- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.
