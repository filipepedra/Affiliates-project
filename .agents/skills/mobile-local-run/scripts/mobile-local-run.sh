#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: mobile-local-run.sh <worktree-path-or-name>" >&2
  exit 1
fi

input_target="$1"

require_command() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required command '$cmd' not found." >&2
    exit 1
  fi
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
skill_repo_root="$(cd "$script_dir/../../../.." && pwd -P)"

derive_worktree_root_from_repo() {
  local repo_root="$1"
  local repo_parent
  repo_parent="$(dirname "$repo_root")"
  if [[ "$(basename "$repo_parent")" == "worktrees" ]]; then
    printf "%s\n" "$repo_parent"
  else
    printf "%s/worktrees\n" "$repo_parent"
  fi
}

resolve_target_path() {
  local target="$1"
  local candidate=""

  if [[ "$target" == /* ]]; then
    candidate="$target"
  elif [[ -d "$target" ]]; then
    candidate="$(cd "$target" && pwd -P)"
  else
    local default_worktree_root
    default_worktree_root="$(derive_worktree_root_from_repo "$skill_repo_root")"
    candidate="${default_worktree_root}/${target}"
  fi

  if [[ ! -d "$candidate" ]]; then
    echo "Error: worktree path not found: $candidate" >&2
    exit 1
  fi

  printf "%s\n" "$(cd "$candidate" && pwd -P)"
}

wait_for_log_pattern() {
  local log_file="$1"
  local regex="$2"
  local timeout_seconds="$3"
  local pid="$4"
  local deadline=$((SECONDS + timeout_seconds))

  while (( SECONDS < deadline )); do
    if [[ -f "$log_file" ]] && grep -Eaq "$regex" "$log_file"; then
      return 0
    fi

    if ! kill -0 "$pid" >/dev/null 2>&1; then
      return 2
    fi

    sleep 2
  done

  return 1
}

wait_for_demo_login_200() {
  local url="$1"
  local timeout_seconds="$2"
  local last_code="000"
  local deadline=$((SECONDS + timeout_seconds))

  while (( SECONDS < deadline )); do
    local code
    code="$(curl -sS --max-time 5 --max-redirs 0 -o /dev/null -w '%{http_code}' "$url" || true)"
    if [[ "$code" == "200" ]]; then
      DEMO_LOGIN_HTTP_CODE="$code"
      return 0
    fi
    last_code="$code"
    sleep 5
  done

  DEMO_LOGIN_HTTP_CODE="$last_code"
  return 1
}

print_tail() {
  local label="$1"
  local log_file="$2"
  if [[ -f "$log_file" ]]; then
    echo "---- ${label} (last 20 lines) ----"
    tail -n 20 "$log_file" || true
  fi
}

for cmd in node npm gh curl script git; do
  require_command "$cmd"
done

worktree_path="$(resolve_target_path "$input_target")"

if ! git -C "$worktree_path" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: '$worktree_path' is not a git worktree." >&2
  exit 1
fi

if [[ ! -d "$worktree_path/apps/mobile" ]]; then
  echo "Error: '$worktree_path/apps/mobile' was not found." >&2
  exit 1
fi

worktree_path="$(cd "$worktree_path" && pwd -P)"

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
done < <(git -C "$worktree_path" worktree list --porcelain)

env_source=""
if [[ -n "$main_worktree" && -f "$main_worktree/.env" ]]; then
  env_source="$main_worktree/.env"
elif [[ -f "$skill_repo_root/.env" ]]; then
  env_source="$skill_repo_root/.env"
fi

if [[ ! -f "$worktree_path/.env" ]]; then
  if [[ -z "$env_source" ]]; then
    echo "Error: root .env not found. Expected '$main_worktree/.env' or '$skill_repo_root/.env'." >&2
    exit 1
  fi
  cp "$env_source" "$worktree_path/.env"
  echo "env_synced: copied .env from $env_source"
else
  echo "env_synced: existing $worktree_path/.env"
fi

echo "Running npm ci in $worktree_path..."
(cd "$worktree_path" && npm ci)
echo "npm_ci_done: root"

echo "Running npm ci in $worktree_path/apps/mobile..."
(cd "$worktree_path/apps/mobile" && npm ci)
echo "npm_ci_done: apps/mobile"

if ! (
  cd "$worktree_path/apps/mobile" &&
  node -e "require.resolve('expo/package.json');require.resolve('@clerk/clerk-expo/package.json');require.resolve('react-native-webview/package.json');"
); then
  echo "Error: mobile dependency resolution failed after npm ci." >&2
  exit 1
fi
echo "npm_ci_done: mobile_deps_validated"

timestamp="$(date +%Y%m%d-%H%M%S)"
run_dir="$worktree_path/.tmp/mobile-local-run/$timestamp"
mkdir -p "$run_dir"

next_log="$run_dir/next.log"
inngest_log="$run_dir/inngest.log"
expo_log="$run_dir/expo.log"

start_pty_process() {
  local log_file="$1"
  local command="$2"
  script -q "$log_file" zsh -lc "$command" >/dev/null 2>&1 &
  echo "$!"
}

next_pid="$(start_pty_process "$next_log" "cd \"$worktree_path\" && npm run dev")"
next_url=""
next_port=""
if wait_for_log_pattern "$next_log" "http://localhost:[0-9]+" 120 "$next_pid"; then
  next_url="$(grep -Eao 'http://localhost:[0-9]+' "$next_log" | tail -n 1 || true)"
  next_port="$(echo "$next_url" | sed -E 's#.*:([0-9]+)$#\1#')"
  echo "next_ready: ok ($next_url)"
else
  echo "next_ready: failed"
  echo "selected_port: unavailable"
  echo "session_ids: next=$next_pid"
  echo "logs: next=$next_log"
  print_tail "next.log" "$next_log"
  exit 1
fi

inngest_pid="$(start_pty_process "$inngest_log" "cd \"$worktree_path\" && npm run inngest:dev -- -u \"$next_url/api/inngest\"")"
expo_pid="$(start_pty_process "$expo_log" "cd \"$worktree_path/apps/mobile\" && npm run start -- --lan")"

DEMO_LOGIN_HTTP_CODE="000"
inngest_ready="false"
expo_ready="false"
failed_check=""

if wait_for_demo_login_200 "$next_url/demo-login" 60; then
  :
else
  failed_check="demo_login_http"
fi

if wait_for_log_pattern "$inngest_log" "Registered|Connected|registered|connected|Listening|listening|Serving|serving|Ready|ready" 60 "$inngest_pid"; then
  inngest_ready="true"
  echo "inngest_ready: ok"
else
  if [[ -z "$failed_check" ]]; then
    failed_check="inngest_ready"
  fi
  echo "inngest_ready: failed"
fi

if wait_for_log_pattern "$expo_log" "Metro waiting on|Waiting on exp://|Scan the QR code|Starting Metro Bundler" 90 "$expo_pid"; then
  expo_ready="true"
  echo "expo_ready: ok"
else
  if [[ -z "$failed_check" ]]; then
    failed_check="expo_ready"
  fi
  echo "expo_ready: failed"
fi

expo_url="$(grep -Eao 'exp://[^[:space:]]+' "$expo_log" | tail -n 1 || true)"

stack_ready="true"
if [[ "$DEMO_LOGIN_HTTP_CODE" != "200" || "$inngest_ready" != "true" || "$expo_ready" != "true" ]]; then
  stack_ready="false"
fi

echo "selected_port: $next_port"
echo "session_ids: next=$next_pid inngest=$inngest_pid expo=$expo_pid"
echo "readiness_evidence: demo_login_http=$DEMO_LOGIN_HTTP_CODE inngest_ready=$inngest_ready expo_ready=$expo_ready"
if [[ -n "$expo_url" ]]; then
  echo "expo_lan_url: $expo_url"
else
  echo "expo_lan_url: not-detected-yet (check $expo_log)"
fi
echo "logs: next=$next_log inngest=$inngest_log expo=$expo_log"
echo "stack_ready: $stack_ready"

echo "Expo Go checklist:"
echo "1. Connect phone and computer to the same local network."
echo "2. Open Expo Go on your phone."
if [[ -n "$expo_url" ]]; then
  echo "3. Scan the QR shown in Expo terminal (or open this LAN URL): $expo_url"
else
  echo "3. Scan the QR shown in Expo terminal log: $expo_log"
fi
echo "4. Confirm the mobile shell loads and reaches the Clerk bridge/login path."
echo "5. Keep this stack running while validating the flow."

if [[ "$stack_ready" != "true" ]]; then
  echo "failing_check: ${failed_check:-unknown}"
  print_tail "next.log" "$next_log"
  print_tail "inngest.log" "$inngest_log"
  print_tail "expo.log" "$expo_log"
  exit 1
fi

