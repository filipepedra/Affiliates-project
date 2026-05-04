# Terminal

## Terminal apps

- Cmux: workspace and pane multiplexer for organizing terminal and browser sessions.
- Starship: shell prompt with contextual modules and symbols.
- Yazi: terminal file manager for fast navigation across files and directories.
- Lazygit: TUI for Git operations in the terminal.
- Delta: syntax-highlighted pager for Git diffs in terminal workflows.
- Micro: lightweight text editor used for quick terminal editing.
- Fd: file search tool that is faster and more ergonomic than `find`.

## Installation guide

### Cmux

- Download the DMG from the official GitHub repository: `https://github.com/manaflow-ai/cmux`.
- Verify the install by running `cmux --help` or `cmux identify --json`.
- Ghostty comes bundled with cmux in this setup.
- If you keep project-specific workflows, place related notes or terminal assets in this folder.

#### Codex native hooks integration

- Install native Codex hooks with `cmux codex install-hooks`.
- This command updates `~/.codex/hooks.json` with `cmux codex-hook` events and enables `features.codex_hooks = true` in `~/.codex/config.toml` if needed.
- Verify the integration by checking `~/.codex/hooks.json` for:
  - `cmux codex-hook session-start`
  - `cmux codex-hook prompt-submit`
  - `cmux codex-hook stop`
- If Codex is already running, restart the session so hooks are reloaded.
- Remove the native integration with `cmux codex uninstall-hooks`.

### Starship

- Install it with `brew install starship`.
- Enable it in your shell startup file with `eval "$(starship init zsh)"`.
- Copy [`starship/starship.toml`](starship/starship.toml) to `~/.config/starship.toml`.

### Yazi

- Install it with `brew install yazi`.
- Copy [`yazi/yazi.toml`](yazi/yazi.toml) to `~/.config/yazi/yazi.toml`.
- Copy [`yazi/keymap.toml`](yazi/keymap.toml) to `~/.config/yazi/keymap.toml`.
- Verify the install by running `yazi`.

### Lazygit

- Install it with `brew install lazygit`.
- Install Delta with `brew install git-delta` (or `brew install delta`).
- Copy [`lazygit/config.yml`](lazygit/config.yml) to the Lazygit config directory shown by `lazygit --print-config-dir`.
- On macOS, this path is usually `~/Library/Application Support/lazygit/config.yml`.
- Verify the install by running `lazygit`.
- In this setup, Lazygit uses Delta as its diff pager (Diff panel), while Micro remains the file editor.

### Micro

- Install it with `brew install micro`.
- Verify the install by running `micro --version`.
- There is no custom Micro editor UI config currently versioned in this folder.
- The shell snippet [`zshrc/config.zsh`](zshrc/config.zsh) sets `VISUAL=micro` and `EDITOR=micro`, so Pi/Codex and other CLIs open Micro as the external editor.

### Fd

- Install it with `brew install fd`.
- Verify the install by running `fd --version`.
- `fd` does not currently require a dedicated config file in this repository.

## Configs

- [`starship/starship.toml`](starship/starship.toml): configures the shell prompt shown by Starship, including symbols and enabled/disabled modules.
- [`zshrc/config.zsh`](zshrc/config.zsh): stores the reusable shell snippet for the Codex wrapper, the `VISUAL`/`EDITOR` Micro defaults, plus the `y`, `g`, and `cl` aliases.
- [`yazi/yazi.toml`](yazi/yazi.toml): defines Yazi behavior such as layout ratio, hidden files, and the default opener.
- [`yazi/keymap.toml`](yazi/keymap.toml): adds custom Yazi keybindings, including opening LazyGit from inside Yazi.
- [`lazygit/config.yml`](lazygit/config.yml): customizes LazyGit editor behavior, uses Delta as the diff pager, and adds a command to open Yazi from the files view.
- [`gh-dash/config.yml`](gh-dash/config.yml): captures a personal `gh-dash` layout and filters for the current Teller fork; update the `repo:` filters before reusing it elsewhere.
- [`cmux/keybinds.json`](cmux/keybinds.json): versioned backup of the custom cmux keyboard shortcuts exported from local app preferences.
- [`cmux/ghostty/config.ghostty`](cmux/ghostty/config.ghostty): stores the current Ghostty theme selection.
- [`karabiner`](karabiner): reserved folder for Karabiner-related terminal keyboard mappings.

## Configured aliases

### Codex

To activate the aliases in this repository, source the snippet from your shell startup file:

- `source /path/to/repo/.terminal/zshrc/config.zsh`

The [`zshrc/config.zsh`](zshrc/config.zsh) snippet defines a `c()` shell function that wraps the Codex CLI.

- `c <args>` runs `codex -a never -s danger-full-access <args>` by default.
- `c f <args>` expands to `codex fork <args>`.
- `c r <args>` expands to `codex resume <args>`.
- If approval or sandbox flags are explicitly passed, the wrapper respects them and forwards the command as-is.
- These defaults intentionally disable approval prompts and grant full filesystem access, so review the wrapper before sourcing it on a machine where that is not appropriate.

### Editor defaults and other shell aliases

The same [`zshrc/config.zsh`](zshrc/config.zsh) snippet also defines Micro as the default external editor:

- `VISUAL=micro`
- `EDITOR=micro`

It also defines:

- `y` -> `yazi`
- `l` -> `lazygit`
- `g` -> `gemini --yolo`
- `cl` -> `claude --dangerously-skip-permissions`

These provide editor defaults and short shell aliases for the local terminal tools.

## Keybinds

### Cmux

The [`cmux/keybinds.json`](cmux/keybinds.json) file stores the exported `shortcut.*` bindings from the local cmux app preferences.

- `Cmd+Opt+↑` -> focus up
- `Cmd+Opt+↓` -> focus down
- `Cmd+Ctrl+←` -> focus left
- `Cmd+Ctrl+→` -> focus right
- `Cmd+Shift+←` -> previous surface
- `Cmd+Shift+→` -> next surface
- `Cmd+Shift+↑` -> previous sidebar tab
- `Cmd+Shift+↓` -> next sidebar tab
- `Ctrl+T` -> open browser
- `Ctrl+D` -> split browser right

### Yazi

The [`yazi/keymap.toml`](yazi/keymap.toml) file adds:

- `L` -> opens `lazygit` from inside Yazi

## Notes

- Micro is configured as the default external editor through [`zshrc/config.zsh`](zshrc/config.zsh); no custom Micro UI config is currently versioned.
- `fd` is part of the terminal toolset used by the environment, but it does not currently have a dedicated config file tracked here.
