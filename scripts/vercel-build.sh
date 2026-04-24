#!/usr/bin/env bash
set -euo pipefail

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
