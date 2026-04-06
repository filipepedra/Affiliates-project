#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: worktree-remove.sh <name|#issue_number>" >&2
  exit 1
fi

target="$1"

if [[ "$target" == .* || "$target" == */* ]]; then
  echo "Error: invalid target '$target'. Use a worktree name or #issue_number." >&2
  exit 1
fi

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
resolved_name="$target"
resolved_workspace_name=""

if [[ "$target" =~ ^#?[0-9]+$ ]]; then
  issue_number="${target#\#}"
  if ! command -v cmux >/dev/null 2>&1; then
    echo "Error: cmux is required to resolve #${issue_number}, but 'cmux' is not available." >&2
    exit 1
  fi

  cmux_output="$(cmux list-workspaces --id-format both)"
  workspace_matches=()
  while IFS= read -r raw_line; do
    line="$raw_line"
    line="${line#\* }"
    line="${line#  }"
    line="${line%%[[:space:]]\[*\]}"
    line="${line#workspace:[0-9]*  }"
    line="${line#\[stacked\] }"
    line="$(echo "$line" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')"
    [[ -n "$line" ]] || continue

    if [[ "$line" =~ (^|[^0-9])#${issue_number}([^0-9]|$) ]]; then
      workspace_matches+=("$line")
    fi
  done <<< "$cmux_output"

  if [[ ${#workspace_matches[@]} -eq 0 ]]; then
    echo "Error: no cmux workspace found containing issue #${issue_number} in its name." >&2
    exit 1
  fi

  if [[ ${#workspace_matches[@]} -gt 1 ]]; then
    printf "Error: multiple cmux workspaces match issue #%s:\n" "$issue_number" >&2
    for match in "${workspace_matches[@]}"; do
      printf " - %s\n" "$match" >&2
    done
    echo "Please pass the exact worktree name." >&2
    exit 1
  fi

  resolved_workspace_name="${workspace_matches[0]}"
  if [[ "$resolved_workspace_name" =~ ^#${issue_number}[[:space:]]+(.+)$ ]]; then
    resolved_name="${BASH_REMATCH[1]}"
  fi

  if [[ "$resolved_name" == "$target" || -z "$resolved_name" ]]; then
    shopt -s nullglob
    candidate_worktrees=()
    for dir in "${worktree_root}"/*; do
      [[ -d "$dir" ]] || continue
      candidate="$(basename "$dir")"
      if [[ "$resolved_workspace_name" == *"$candidate"* ]]; then
        candidate_worktrees+=("$candidate")
      fi
    done
    shopt -u nullglob

    if [[ ${#candidate_worktrees[@]} -eq 1 ]]; then
      resolved_name="${candidate_worktrees[0]}"
    elif [[ ${#candidate_worktrees[@]} -gt 1 ]]; then
      printf "Error: workspace '%s' matches multiple worktrees:\n" "$resolved_workspace_name" >&2
      for candidate in "${candidate_worktrees[@]}"; do
        printf " - %s\n" "$candidate" >&2
      done
      echo "Please pass the exact worktree name." >&2
      exit 1
    fi
  fi

  if [[ -z "$resolved_name" || "$resolved_name" == "$target" ]]; then
    echo "Error: could not derive worktree name from workspace '${resolved_workspace_name}'. Please pass the exact worktree name." >&2
    exit 1
  fi

  echo "Resolved issue #${issue_number} via cmux workspace '${resolved_workspace_name}' to worktree '${resolved_name}'"
fi

if [[ "$resolved_name" == .* || "$resolved_name" == */* ]]; then
  echo "Error: invalid worktree name '$resolved_name'. Use a plain name without slashes or leading dots." >&2
  exit 1
fi

worktree_dir="${worktree_root}/${resolved_name}"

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

if git -C "$main_worktree" show-ref --verify --quiet "refs/heads/$resolved_name"; then
  git -C "$main_worktree" branch -D "$resolved_name" >/dev/null
  echo "Deleted local branch $resolved_name"
else
  echo "Local branch $resolved_name not found; skipped local branch deletion"
fi

remote="origin"
if git -C "$main_worktree" remote get-url "$remote" >/dev/null 2>&1; then
  if git -C "$main_worktree" ls-remote --exit-code --heads "$remote" "$resolved_name" >/dev/null 2>&1; then
    if git -C "$main_worktree" push "$remote" --delete "$resolved_name" >/dev/null 2>&1; then
      echo "Deleted remote branch $remote/$resolved_name"
    else
      echo "Warning: failed to delete remote branch $remote/$resolved_name" >&2
    fi
  fi
fi

echo "Worktree removed at $worktree_dir"
