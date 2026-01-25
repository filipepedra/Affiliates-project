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

worktree_created=false
in_worktree=false

mkdir -p "$worktree_root"

if [[ -e "$worktree_dir" ]]; then
  echo "Error: path $worktree_dir already exists." >&2
  exit 1
fi

if git -C "$main_worktree" show-ref --verify --quiet "refs/heads/${name}"; then
  echo "Error: local branch ${name} already exists." >&2
  exit 1
fi

if ! git check-ref-format --branch "$name" >/dev/null 2>&1; then
  echo "Error: '${name}' is not a valid branch name." >&2
  exit 1
fi

log_file="$(mktemp)"
exec 3>&1 4>&2
cleanup() {
  rm -f "$log_file"
}
cleanup_worktree_and_branch() {
  if [[ "$worktree_created" == true ]]; then
    git -C "$main_worktree" worktree remove "$worktree_dir" >/dev/null 2>&1 || true
    git -C "$main_worktree" branch -D "$name" >/dev/null 2>&1 || true
  fi
}
fail() {
  local status=${1:-1}
  local message=${2:-"worktree-create failed."}
  trap - ERR
  if [[ "$in_worktree" == true ]]; then
    popd >/dev/null 2>&1 || true
  fi
  cleanup_worktree_and_branch
  exec 1>&3 2>&4
  echo "Error: $message" >&2
  tail -n 20 "$log_file" >&2
  cleanup
  exit "$status"
}
trap 'fail "$?" "worktree-create failed."' ERR

exec >"$log_file" 2>&1

# Ensure origin/main is up to date
if git -C "$main_worktree" remote get-url origin >/dev/null 2>&1; then
  git -C "$main_worktree" fetch origin main --quiet
fi

git -C "$main_worktree" worktree add -b "$name" "$worktree_dir" origin/main
worktree_created=true

pushd "$worktree_dir" >/dev/null
in_worktree=true

git push -u origin "$name"

if ! npm ci; then
  npm_status=$?
  fail "$npm_status" "npm ci failed while setting up the worktree."
fi

if [[ -f "$root_dir/.env" ]]; then
  cp "$root_dir/.env" .env
else
  echo "Warning: $root_dir/.env not found; copy manually if needed." >&4
fi

popd >/dev/null
in_worktree=false

exec 1>&3 2>&4
cleanup

echo "Worktree created at $worktree_dir"
echo "To open Codex in the new worktree:"
echo "  cd \"$worktree_dir\" && codex"
