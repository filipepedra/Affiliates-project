#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: worktree-remove.sh <name>" >&2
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

worktree_root="$(dirname "$main_worktree")/worktrees"
worktree_dir="${worktree_root}/${name}"

if [[ ! -e "$worktree_dir" ]]; then
  echo "Error: path $worktree_dir does not exist." >&2
  exit 1
fi

current_root="$(git rev-parse --show-toplevel)"
if [[ "$current_root" == "$worktree_dir" ]]; then
  echo "Error: cannot remove the current worktree. Run from another worktree." >&2
  exit 1
fi

git -C "$main_worktree" worktree remove "$worktree_dir"

if git -C "$main_worktree" show-ref --verify --quiet "refs/heads/$name"; then
  branch_delete_output="$(git -C "$main_worktree" branch -D "$name")"
  echo "${branch_delete_output/Deleted branch/Deleted local branch}"
else
  echo "Local branch $name not found; skipped local branch deletion"
fi

remote="origin"
if git -C "$main_worktree" remote get-url "$remote" >/dev/null 2>&1; then
  if git -C "$main_worktree" ls-remote --exit-code --heads "$remote" "$name" >/dev/null 2>&1; then
    if git -C "$main_worktree" push "$remote" --delete "$name" >/dev/null 2>&1; then
      echo "Deleted remote branch $remote/$name"
    else
      echo "Warning: failed to delete remote branch $remote/$name" >&2
    fi
  fi
fi

echo "Worktree removed at $worktree_dir"
