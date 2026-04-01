#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: worktree-create.sh <name> [base-branch]" >&2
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
mobile_bootstrap_status="ok"
mobile_bootstrap_reason=""
mobile_web_url="http://localhost:3000"
mobile_expo_url="exp://localhost:8081"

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

strip_surrounding_quotes() {
  local value="$1"
  if [[ "$value" =~ ^\".*\"$ || "$value" =~ ^\'.*\'$ ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf "%s" "$value"
}

set_mobile_bootstrap_warning() {
  local reason="$1"
  if [[ "$mobile_bootstrap_status" != "warning" ]]; then
    mobile_bootstrap_status="warning"
    mobile_bootstrap_reason="$reason"
  fi
}

read_env_value() {
  local source_env_file="$1"
  local key="$2"
  local value_line=""
  if [[ ! -f "$source_env_file" ]]; then
    return 1
  fi
  value_line="$(grep -m1 "^${key}=" "$source_env_file" || true)"
  if [[ -z "$value_line" ]]; then
    return 1
  fi
  local value="${value_line#${key}=}"
  value="$(strip_surrounding_quotes "${value%$'\r'}")"
  printf "%s" "$value"
}

resolve_lan_ip() {
  local lan_ip=""
  lan_ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
  if [[ -z "$lan_ip" ]]; then
    lan_ip="$(ipconfig getifaddr en1 2>/dev/null || true)"
  fi
  if [[ -z "$lan_ip" ]]; then
    lan_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  printf "%s" "$lan_ip"
}

warn_if_non_local_web_origin() {
  local source_env_file="$1"
  local lan_ip="$2"
  local app_base_url=""
  local public_app_url=""
  local app_base_url_line=""
  local public_app_url_line=""

  if [[ ! -f "$source_env_file" ]]; then
    return 0
  fi

  app_base_url_line="$(grep -m1 '^APP_BASE_URL=' "$source_env_file" || true)"
  public_app_url_line="$(grep -m1 '^NEXT_PUBLIC_APP_URL=' "$source_env_file" || true)"

  if [[ -n "$app_base_url_line" ]]; then
    app_base_url="$(strip_surrounding_quotes "${app_base_url_line#APP_BASE_URL=}")"
  fi
  if [[ -n "$public_app_url_line" ]]; then
    public_app_url="$(strip_surrounding_quotes "${public_app_url_line#NEXT_PUBLIC_APP_URL=}")"
  fi

  if [[ -n "$app_base_url" ]] \
    && [[ "$app_base_url" != *"localhost"* ]] \
    && [[ "$app_base_url" != *"127.0.0.1"* ]] \
    && [[ -n "$lan_ip" ]] \
    && [[ "$app_base_url" != *"$lan_ip"* ]]; then
    echo "Warning: APP_BASE_URL=$app_base_url may redirect bridge traffic away from local dev host ($lan_ip)." >&4
  fi

  if [[ -n "$public_app_url" ]] \
    && [[ "$public_app_url" != *"localhost"* ]] \
    && [[ "$public_app_url" != *"127.0.0.1"* ]] \
    && [[ -n "$lan_ip" ]] \
    && [[ "$public_app_url" != *"$lan_ip"* ]]; then
    echo "Warning: NEXT_PUBLIC_APP_URL=$public_app_url may redirect bridge traffic away from local dev host ($lan_ip)." >&4
  fi
}

is_local_database_url() {
  local database_url="$1"
  if [[ "$database_url" == *"localhost"* ]]; then
    return 0
  fi
  if [[ "$database_url" == *"127.0.0.1"* ]]; then
    return 0
  fi
  if [[ "$database_url" == *"@postgres"* ]]; then
    return 0
  fi
  if [[ "$database_url" == *"@db"* ]]; then
    return 0
  fi
  return 1
}

bootstrap_database_schema_if_local() {
  local source_env_file="$worktree_dir/.env"
  local database_url=""

  if ! database_url="$(read_env_value "$source_env_file" "DATABASE_URL")"; then
    echo "Warning: DATABASE_URL not found in $source_env_file; skipping prisma bootstrap." >&4
    set_mobile_bootstrap_warning "DATABASE_URL missing; prisma bootstrap skipped"
    return 0
  fi

  if [[ -z "$database_url" ]]; then
    echo "Warning: DATABASE_URL is empty in $source_env_file; skipping prisma bootstrap." >&4
    set_mobile_bootstrap_warning "DATABASE_URL empty; prisma bootstrap skipped"
    return 0
  fi

  if ! is_local_database_url "$database_url"; then
    echo "INFO: DATABASE_URL points to non-local host; skipping local prisma bootstrap."
    return 0
  fi

  echo "INFO: Starting local prisma bootstrap (migrate deploy -> db push fallback)."
  if npx prisma migrate deploy; then
    echo "INFO: prisma migrate deploy completed."
    return 0
  fi

  echo "Warning: prisma migrate deploy failed; retrying with prisma db push." >&4
  if npx prisma db push; then
    echo "Warning: prisma db push fallback succeeded after migrate deploy failure." >&4
    set_mobile_bootstrap_warning "prisma db push fallback used"
    return 0
  fi

  set_mobile_bootstrap_warning "local prisma bootstrap failed"
  fail 1 "local prisma bootstrap failed (migrate deploy and db push)."
}

setup_mobile_workspace() {
  local mobile_dir="$worktree_dir/apps/mobile"
  local mobile_env_file="$mobile_dir/.env"
  local source_env_file="$worktree_dir/.env"
  local clerk_key=""
  local mobile_status=0
  local lan_ip=""
  local web_app_url_development=""

  echo "INFO: Starting mobile bootstrap for $mobile_dir."

  if [[ ! -d "$mobile_dir" ]]; then
    echo "Warning: $mobile_dir not found; skipping mobile dependency install and .env provisioning." >&4
    return 0
  fi

  if npm --prefix apps/mobile ci; then
    echo "INFO: apps/mobile dependencies installed with npm ci."
  elif npm --prefix apps/mobile ci --legacy-peer-deps; then
    echo "Warning: apps/mobile dependencies installed with npm ci --legacy-peer-deps fallback." >&4
  elif npm --prefix apps/mobile install --legacy-peer-deps; then
    echo "Warning: apps/mobile lockfile is out of sync; dependencies installed with npm install --legacy-peer-deps fallback." >&4
  else
    mobile_status=$?
    fail "$mobile_status" "apps/mobile dependency install failed after ci/install fallback attempts."
  fi

  if [[ -f "$source_env_file" ]]; then
    local clerk_line
    clerk_line="$(grep -m1 '^NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=' "$source_env_file" || true)"
    if [[ -n "$clerk_line" ]]; then
      clerk_key="${clerk_line#NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=}"
      clerk_key="$(strip_surrounding_quotes "${clerk_key%$'\r'}")"
      if [[ -z "$clerk_key" ]]; then
        echo "Warning: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is empty in $source_env_file; apps/mobile/.env will keep an empty EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY." >&4
      fi
    else
      echo "Warning: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY not found in $source_env_file; apps/mobile/.env will keep an empty EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY." >&4
    fi
  else
    echo "Warning: $source_env_file not found; apps/mobile/.env will keep an empty EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY." >&4
  fi

  lan_ip="$(resolve_lan_ip)"
  if [[ -n "$lan_ip" ]]; then
    web_app_url_development="http://$lan_ip:3000"
  else
    web_app_url_development="http://localhost:3000"
    echo "Warning: Could not resolve LAN IP; falling back to localhost for EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT." >&4
    set_mobile_bootstrap_warning "LAN IP unavailable; using localhost URL"
  fi

  warn_if_non_local_web_origin "$source_env_file" "$lan_ip"

  cat >"$mobile_env_file" <<EOF
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=$clerk_key
EXPO_PUBLIC_APP_PROFILE=development
EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT=$web_app_url_development
EOF

  mobile_web_url="$web_app_url_development"
  mobile_expo_url="exp://${lan_ip:-localhost}:8081"

  echo "INFO: Wrote mobile env file at $mobile_env_file."
}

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

if npm ci; then
  :
elif npm install --legacy-peer-deps; then
  echo "Warning: root npm ci failed; dependencies installed with npm install --legacy-peer-deps fallback." >&4
  set_mobile_bootstrap_warning "root npm install fallback used"
else
  npm_status=$?
  fail "$npm_status" "npm ci failed while setting up the worktree."
fi

if [[ -f "$root_dir/.env" ]]; then
  cp "$root_dir/.env" .env
else
  echo "Warning: $root_dir/.env not found; copy manually if needed." >&4
  set_mobile_bootstrap_warning "root .env missing; copied nothing"
fi

bootstrap_database_schema_if_local
setup_mobile_workspace

popd >/dev/null
in_worktree=false

exec 1>&3 2>&4
cleanup

echo "Worktree created at $worktree_dir"
if [[ "$mobile_bootstrap_status" == "ok" ]]; then
  echo "Mobile bootstrap: ok (web: $mobile_web_url, expo: $mobile_expo_url)"
else
  echo "Mobile bootstrap: warning ($mobile_bootstrap_reason; web: $mobile_web_url, expo: $mobile_expo_url)"
fi
echo "To open Codex in the new worktree:"
echo "  cd \"$worktree_dir\" && codex"
