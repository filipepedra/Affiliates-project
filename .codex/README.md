# Codex

## Intro
The `.codex` folder contains Codex configuration files.

## Root files
- `config.toml`: top-level Codex configuration (agent defaults, feature flags and MCPs).
- `prompts/`: folder with Teller custom slash commands.
- `.codex/karabiner/codex-macros.json`: macro pack to facilitate switching between GPT models.

## How to configure Codex on your computer
1. Copy `config.toml` to `~/codex`.
2. Update the directory paths in `~/codex/config.toml`.
3. Copy all files from `prompts/` to `~/codex/prompts`.
4. Restart Codex.

## Karabiner macro installation
1. Download and install Karabiner Elements.
2. Place `.codex/karabiner/complex_modifications/codex-macros.json` into `~/.config/karabiner/assets/complex_modifications`.
3. Open Karabiner and select **Complex Modifications** → **Add rule**.
4. Under **Codex Macros (Warp only)** click **Enable All**.

## How to use prompts
Press `/`, type the prompt name, and press Enter.

### Prompt list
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


## How to use Karabiner macros
Just press the shortcuts listed below.

### Macro list
- ⌘⇧1 → gpt-5.1-codex-mini-medium
- ⌘⇧2 → gpt-5.2-medium
- ⌘⇧3 → gpt-5.2-high
- ⌘⇧4 → gpt-5.2-extra-high

## Maintenance tips
- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.
