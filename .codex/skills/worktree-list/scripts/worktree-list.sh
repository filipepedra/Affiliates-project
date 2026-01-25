#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 0 ]]; then
  echo "Usage: worktree-list.sh" >&2
  exit 1
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: run inside a git repository." >&2
  exit 1
fi

index=1
while read -r key value; do
  if [[ "$key" == "worktree" ]]; then
    name="$(basename "$value")"
    echo "${index}. ${name}"
    index=$((index + 1))
  fi
done < <(git worktree list --porcelain)
