#!/usr/bin/env bash
set -euo pipefail

# Prisma migrate deploy requires a direct (non-pooled) connection to acquire
# pg_advisory_lock. Neon pooler URLs contain "-pooler." in the hostname;
# strip it to derive the direct URL when DIRECT_DATABASE_URL is not set.
if [ -z "${DIRECT_DATABASE_URL:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
  export DIRECT_DATABASE_URL="${DATABASE_URL//-pooler./.}"
fi

retry_migrate_deploy() {
  local attempts=3
  local delay_seconds=8
  local attempt=1

  while [ "$attempt" -le "$attempts" ]; do
    local output
    if output="$(npx prisma migrate deploy 2>&1)"; then
      printf '%s\n' "$output"
      return 0
    fi

    printf '%s\n' "$output" >&2
    if ! grep -q "Timed out trying to acquire a postgres advisory lock" <<<"$output"; then
      return 1
    fi

    if [ "$attempt" -eq "$attempts" ]; then
      return 1
    fi

    echo "Prisma advisory lock timeout detected; retrying migrate deploy (${attempt}/${attempts})..." >&2
    sleep "$delay_seconds"
    attempt=$((attempt + 1))
  done

  return 1
}

npx prisma generate
retry_migrate_deploy
npx next build
