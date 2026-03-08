# Terminal

## Terminal apps

- Cmux: workspace and pane multiplexer for organizing terminal and browser sessions.
- Starship: shell prompt with contextual modules and symbols.
- Yazi: terminal file manager for fast navigation across files and directories.
- Lazygit: TUI for Git operations in the terminal.
- Micro: lightweight text editor used for quick terminal editing.
- Fd: file search tool that is faster and more ergonomic than `find`.

## Installation guide

### Cmux

- Download the DMG from the official GitHub repository: `https://github.com/manaflow-ai/cmux`.
- Verify the install by running `cmux --help` or `cmux identify --json`.
- Ghostty comes bundled with cmux in this setup.
- If you keep project-specific workflows, place related notes or terminal assets in this folder.

### Starship

- Install it with `brew install starship`.
- Enable it in your shell startup file with `eval "$(starship init zsh)"`.
- Copy [`starship/starship.toml`](/Users/thomasmachado/Github/teller/.terminal/starship/starship.toml) to `~/.config/starship.toml`.

### Yazi

- Install it with `brew install yazi`.
- Copy [`yazi/yazi.toml`](/Users/thomasmachado/Github/teller/.terminal/yazi/yazi.toml) to `~/.config/yazi/yazi.toml`.
- Copy [`yazi/keymap.toml`](/Users/thomasmachado/Github/teller/.terminal/yazi/keymap.toml) to `~/.config/yazi/keymap.toml`.
- Verify the install by running `yazi`.

### Lazygit

- Install it with `brew install lazygit`.
- Copy [`lazygit/config.yml`](/Users/thomasmachado/Github/teller/.terminal/lazygit/config.yml) to `~/.config/lazygit/config.yml`.
- Verify the install by running `lazygit`.

### Micro

- Install it with `brew install micro`.
- Verify the install by running `micro --version`.
- There is no custom Micro config currently versioned in this folder.

### Fd

- Install it with `brew install fd`.
- Verify the install by running `fd --version`.
- `fd` does not currently require a dedicated config file in this repository.

## Configs

- [`starship/starship.toml`](/Users/thomasmachado/Github/teller/.terminal/starship/starship.toml): configures the shell prompt shown by Starship, including symbols and enabled/disabled modules.
- [`zshrc/config.zsh`](/Users/thomasmachado/Github/teller/.terminal/zshrc/config.zsh): stores the reusable shell snippet for the Codex wrapper and the `y` alias.
- [`yazi/yazi.toml`](/Users/thomasmachado/Github/teller/.terminal/yazi/yazi.toml): defines Yazi behavior such as layout ratio, hidden files, and the default opener.
- [`yazi/keymap.toml`](/Users/thomasmachado/Github/teller/.terminal/yazi/keymap.toml): adds custom Yazi keybindings, including opening LazyGit from inside Yazi.
- [`lazygit/config.yml`](/Users/thomasmachado/Github/teller/.terminal/lazygit/config.yml): customizes LazyGit editor behavior and adds a command to open Yazi from the files view.
- [`cmux/keybinds.json`](/Users/thomasmachado/Github/teller/.terminal/cmux/keybinds.json): versioned backup of the custom cmux keyboard shortcuts exported from local app preferences.
- [`cmux/ghostty/config.ghostty`](/Users/thomasmachado/Github/teller/.terminal/cmux/ghostty/config.ghostty): stores the current Ghostty theme selection.
- [`karabiner`](/Users/thomasmachado/Github/teller/.terminal/karabiner): reserved folder for Karabiner-related terminal keyboard mappings.

## Configured aliases

### Codex

The [`zshrc/config.zsh`](/Users/thomasmachado/Github/teller/.terminal/zshrc/config.zsh) snippet defines a `c()` shell function that wraps the Codex CLI.

- `c <args>` runs `codex -a never -s danger-full-access <args>` by default.
- `c f <args>` expands to `codex fork <args>`.
- `c r <args>` expands to `codex resume <args>`.
- If approval or sandbox flags are explicitly passed, the wrapper respects them and forwards the command as-is.

### Yazi

The same [`zshrc/config.zsh`](/Users/thomasmachado/Github/teller/.terminal/zshrc/config.zsh) snippet also defines:

- `y` -> `yazi`

This gives a short shell alias for opening the Yazi file manager.

## Keybinds

### Cmux

The [`cmux/keybinds.json`](/Users/thomasmachado/Github/teller/.terminal/cmux/keybinds.json) file stores the exported `shortcut.*` bindings from the local cmux app preferences.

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

The [`yazi/keymap.toml`](/Users/thomasmachado/Github/teller/.terminal/yazi/keymap.toml) file adds:

- `L` -> opens `lazygit` from inside Yazi

## Notes

- There is currently no custom versioned config for Micro in this folder.
- `fd` is part of the terminal toolset used by the environment, but it does not currently have a dedicated config file tracked here.
