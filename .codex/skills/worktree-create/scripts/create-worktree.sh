#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: create-worktree.sh <name>" >&2
  exit 1
fi

name="$1"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: run inside a git repository." >&2
  exit 1
fi

main_worktree=""
current_worktree=""
while read -r key value; do
  case "$key" in
    worktree)
      current_worktree="$value"
      ;;
    branch)
      if [[ "$value" == "refs/heads/main" ]]; then
        main_worktree="$current_worktree"
        break
      fi
      ;;
  esac
done < <(git worktree list --porcelain)

if [[ -z "$main_worktree" ]]; then
  echo "Error: could not find the worktree for branch main." >&2
  exit 1
fi

root_dir="$main_worktree"
worktree_root="$(dirname "$main_worktree")/worktrees"
worktree_dir="${worktree_root}/${name}"

mkdir -p "$worktree_root"

if [[ -e "$worktree_dir" ]]; then
  echo "Error: path $worktree_dir already exists." >&2
  exit 1
fi

if git -C "$main_worktree" show-ref --verify --quiet "refs/heads/${name}"; then
  echo "Error: local branch ${name} already exists." >&2
  exit 1
fi

log_file="$(mktemp)"
exec 3>&1 4>&2
cleanup() {
  rm -f "$log_file"
}
on_error() {
  local status=$?
  exec 1>&3 2>&4
  echo "Error: worktree-create failed." >&2
  tail -n 20 "$log_file" >&2
  cleanup
  exit "$status"
}
trap on_error ERR

exec >"$log_file" 2>&1

# Ensure origin/main is up to date
if git -C "$main_worktree" remote get-url origin >/dev/null 2>&1; then
  git -C "$main_worktree" fetch origin main --quiet
fi

git -C "$main_worktree" worktree add -b "$name" "$worktree_dir" origin/main

pushd "$worktree_dir" >/dev/null

git push -u origin "$name"

npm ci

if [[ -f "$root_dir/.env" ]]; then
  cp "$root_dir/.env" .env
else
  echo "Warning: $root_dir/.env not found; copy manually if needed." >&4
fi

popd >/dev/null

exec 1>&3 2>&4
cleanup

echo "Worktree created at $worktree_dir"
echo "To open Codex in the new worktree:"
echo "  cd \"$worktree_dir\" && codex"
