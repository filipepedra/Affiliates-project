#!/usr/bin/env bash

set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  edit_issue_project_fields.sh --issue <number> [--status "<status>"] [--area "<area>"]

Allowed status:
  Backlog | Stand by | Todo | In Progress | Done

Allowed area:
  Dev | Sync | PFM | Split | Notifications | Teller agent | Payments
EOF
}

PROJECT_OWNER="thomaspmach"
PROJECT_TITLE="Teller"
ISSUE_NUMBER=""
STATUS=""
AREA=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --issue)
      ISSUE_NUMBER="${2:-}"
      shift 2
      ;;
    --status)
      STATUS="${2:-}"
      shift 2
      ;;
    --area)
      AREA="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

[[ -n "$ISSUE_NUMBER" ]] || { echo "--issue is required" >&2; exit 1; }
if [[ -z "$STATUS" && -z "$AREA" ]]; then
  echo "At least one of --status or --area is required" >&2
  exit 1
fi

if [[ -n "$STATUS" ]]; then
  case "$STATUS" in
    Backlog|"Stand by"|Todo|"In Progress"|Done) ;;
    *)
      echo "Invalid --status: $STATUS" >&2
      exit 1
      ;;
  esac
fi

if [[ -n "$AREA" ]]; then
  case "$AREA" in
    Dev|Sync|PFM|Split|Notifications|"Teller agent"|Payments) ;;
    *)
      echo "Invalid --area: $AREA" >&2
      exit 1
      ;;
  esac
fi

ISSUE_URL="$(gh issue view "$ISSUE_NUMBER" --json url --jq '.url')"
PROJECT_JSON="$(gh project list --owner "$PROJECT_OWNER" --format json)"
PROJECT_NUMBER="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .number')"
PROJECT_ID="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .id')"
ITEM_ID="$(gh project item-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json --limit 500 \
  | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')"
[[ -n "$ITEM_ID" ]] || { echo "Failed to resolve project item id for issue URL: $ISSUE_URL" >&2; exit 1; }
FIELDS_JSON="$(gh project field-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json)"

if [[ -n "$STATUS" ]]; then
  STATUS_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')"
  STATUS_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg status "$STATUS" '.fields[] | select(.name=="Status") | .options[] | select(.name==$status) | .id')"
  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$STATUS_FIELD_ID" --single-select-option-id "$STATUS_OPTION_ID" >/dev/null
fi

if [[ -n "$AREA" ]]; then
  AREA_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')"
  AREA_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg area "$AREA" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')"
  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID" >/dev/null
fi

echo "ISSUE_NUMBER=$ISSUE_NUMBER"
[[ -n "$STATUS" ]] && echo "STATUS=$STATUS"
[[ -n "$AREA" ]] && echo "AREA=$AREA"
