# INTRO
`.codex` folder contains Codex configuration files. 

## How to configure Codex on your computer
1. Copy these files exactly as they are into the user’s `~/codex` directory (keeping the same folder structure and filenames).
2. Update the directory paths in `config.toml`.

## Root files
- `config.toml`: top-level Codex configuration (agent defaults, feature flags and MCPs).
- `prompts/`: folder with Teller custom slash commands.

## Prompts
- `prompts/ask-mode.md`: Ask a question and get a complete answer.
- `prompts/spec-mode.md`: Create a spec.
- `prompts/plan-mode.md`: Create an exec plan.
- `prompts/plan-context.md`: Set the active plan context.
- `prompts/mermaid-diagram.md`: Generate a Mermaid diagram using Mermaid MCP.
- `prompts/pr-open.md`: Open a pull request with changes summary.
- `prompts/pr-comment-review.md`: Analyze PR review comments and suggest fixes.
- `prompts/commit.md`: Commit changes.
- `prompts/generate-tests.md`: Generate tests for all modified files in the branch.
- `prompts/generate-docs.md`: Generate documentation in Markdown.
- `prompts/security-check.md`: Codebase security check.

## Maintenance tips
- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.
