#!/usr/bin/env bash
set -euo pipefail

# Prisma migrate deploy requires a direct (non-pooled) connection to acquire
# pg_advisory_lock. Neon pooler URLs contain "-pooler." in the hostname;
# strip it to derive the direct URL when DIRECT_DATABASE_URL is not set.
if [ -z "${DIRECT_URL:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
  export DIRECT_URL="${DATABASE_URL//-pooler./.}"
fi

retry_migrate_deploy() {
  local attempts=5
  local delay_seconds=10
  local attempt=1

  while [ "$attempt" -le "$attempts" ]; do
    local output
    if output="$(npx prisma migrate deploy 2>&1)"; then
      printf '%s\n' "$output"
      return 0
    fi

    printf '%s\n' "$output" >&2

    local is_retryable=0
    if grep -q "Timed out trying to acquire a postgres advisory lock" <<<"$output"; then
      is_retryable=1
    fi
    # Neon serverless databases suspend when idle; P1001 on first connect is
    # a transient cold-start error that resolves after the instance wakes up.
    if grep -q "P1001" <<<"$output" || grep -q "Can't reach database server" <<<"$output"; then
      is_retryable=1
    fi

    if [ "$is_retryable" -eq 0 ]; then
      return 1
    fi

    if [ "$attempt" -eq "$attempts" ]; then
      return 1
    fi

    echo "Transient database error (attempt ${attempt}/${attempts}); retrying in ${delay_seconds}s..." >&2
    sleep "$delay_seconds"
    attempt=$((attempt + 1))
  done

  return 1
}

npx prisma generate
retry_migrate_deploy
npx next build
