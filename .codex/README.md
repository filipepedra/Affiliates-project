# Codex

## Intro
The `.codex` folder contains Codex configuration files.

## Root files
- `config/config.toml`: top-level Codex configuration (agent defaults, feature flags and MCPs).
- `prompts/`: folder with Teller custom slash commands.
- `skills/`: folder with Teller custom skills.
- `.codex/karabiner/codex-macros.json`: macro pack to facilitate switching between GPT models.

## How to configure Codex on your computer
1. Copy `config.toml` to `~/codex`. Just the file without the config directory
(2. and 3. are optional; they enable macOS notifications after the agent finishes a task, which helps with agent management.)
2. Install `terminal-notifier` (`brew install terminal-notifier`)
3. Enable notifications for `terminal-notifier` in macOS settings (add it to Allowed Apps if Do Not Disturb is enabled)
4. Update the directory paths in `~/codex/config.toml`.
(Optional if you want the prompts as slash commands)
5. Copy all files from `prompts/` to `~/codex/prompts`.
6. Restart Codex.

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

## How to use skills
Press `$`, type the skill name, and press Enter.

### Skill list
- `ask` — (question) Ask a question and get a complete answer
- `commit` — Commit changes
- `create-doc` — (filename, context) Create documentation in Markdown
- `create-plan` — (feature, description) Create an implementation plan
- `create-spec` — (feature, description) Create a product specification
- `generate-tests` — Generate tests for all modified files in the branch
- `mermaid-diagram` — (context) Generate or open a mermaid diagram
- `open-pr` — (title) Open a pull request with a changes summary
- `pr-comment-analysis` — (comments) Analyze PR review comments and suggest fixes
- `security-check` — Codebase security check
- `set-plan` — (planPath) Set the active plan context

## How to use Karabiner macros
Just press the shortcuts listed below.

### Macro list
- ⌘⇧1 → gpt-5.1-codex-mini-medium
- ⌘⇧2 → gpt-5.2-medium
- ⌘⇧3 → gpt-5.2-high
- ⌘⇧4 → gpt-5.2-extra-high

## Maintenance tips
- Revisit this README whenever files are added or repurposed so future agents can find the right entry point quickly.