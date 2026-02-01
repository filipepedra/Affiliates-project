#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: create-worktree.sh <name> [base-branch]" >&2
  exit 1
fi

name="$1"
base_branch="${2:-main}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: run inside a git repository." >&2
  exit 1
fi

base_worktree=""
current_worktree=""
while read -r key value; do
  case "$key" in
    worktree)
      current_worktree="$value"
      ;;
    branch)
      if [[ "$value" == "refs/heads/${base_branch}" ]]; then
        base_worktree="$current_worktree"
        break
      fi
      ;;
  esac
done < <(git worktree list --porcelain)

if [[ -z "$base_worktree" ]]; then
  echo "Error: could not find the worktree for branch ${base_branch}." >&2
  exit 1
fi

root_dir="$base_worktree"
repo_root="$(git -C "$base_worktree" rev-parse --show-toplevel)"
repo_parent="$(dirname "$repo_root")"
if [[ "$(basename "$repo_parent")" == "worktrees" ]]; then
  worktree_root="$repo_parent"
else
  worktree_root="${repo_parent}/worktrees"
fi
worktree_dir="${worktree_root}/${name}"

worktree_created=false
in_worktree=false

mkdir -p "$worktree_root"

if [[ -e "$worktree_dir" ]]; then
  echo "Error: path $worktree_dir already exists." >&2
  exit 1
fi

if git -C "$base_worktree" show-ref --verify --quiet "refs/heads/${name}"; then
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
    git -C "$base_worktree" worktree remove "$worktree_dir" >/dev/null 2>&1 || true
    git -C "$base_worktree" branch -D "$name" >/dev/null 2>&1 || true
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
base_ref="$base_branch"
if git -C "$base_worktree" remote get-url origin >/dev/null 2>&1; then
  git -C "$base_worktree" fetch origin "$base_branch" --quiet || true
  if git -C "$base_worktree" show-ref --verify --quiet "refs/remotes/origin/${base_branch}"; then
    base_ref="origin/${base_branch}"
  fi
fi

if ! git -C "$base_worktree" show-ref --verify --quiet "refs/heads/${base_branch}" \
  && ! git -C "$base_worktree" show-ref --verify --quiet "refs/remotes/origin/${base_branch}"; then
  echo "Error: base branch ${base_branch} not found locally or on origin." >&2
  exit 1
fi

git -C "$base_worktree" worktree add -b "$name" "$worktree_dir" "$base_ref"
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
