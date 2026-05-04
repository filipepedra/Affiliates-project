# Launch Codex with the no-prompt Teller defaults unless explicit flags are passed.
c() {
  local codex_bin
  codex_bin="$(command -v codex)"

  if [[ -z "$codex_bin" ]]; then
    echo "codex executable not found in PATH" >&2
    return 127
  fi

  # Support short aliases like `c f ...` and `c r ...`.
  case "${1:-}" in
    f)
      shift
      set -- fork "$@"
      ;;
    r)
      shift
      set -- resume "$@"
      ;;
  esac

  for arg in "$@"; do
    case "$arg" in
      -a|--ask-for-approval|-s|--sandbox|--full-auto|--dangerously-bypass-approvals-and-sandbox)
        command "$codex_bin" "$@"
        return $?
        ;;
    esac
  done

  command "$codex_bin" -a never -s danger-full-access "$@"
}

# Default terminal editor used by Pi/Codex and other CLIs when opening an external editor.
export VISUAL="micro"
export EDITOR="micro"

alias y='yazi'
alias l='lazygit'
alias g='gemini --yolo'
alias cl='claude --dangerously-skip-permissions'
