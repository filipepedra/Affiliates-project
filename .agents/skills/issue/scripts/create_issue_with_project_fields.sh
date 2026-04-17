#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/issue_spec_label_lib.sh"

usage() {
  cat <<'EOF'
Usage:
  create_issue_with_project_fields.sh \
    --title "<title>" \
    [--body "<body>"] \
    [--label "<label>"]... \
    [--area "<area>"] \
    [--status "<status>"] \
    [--milestone "<milestone>"] \
    [--assignee "<username>"]

Defaults:
  --area Dev
  --status Backlog
EOF
}

PROJECT_OWNER="thomaspmach"
PROJECT_TITLE="Teller"
TITLE=""
BODY=""
AREA="Dev"
STATUS="Backlog"
MILESTONE=""
ASSIGNEE=""
LABELS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --title)
      TITLE="${2:-}"
      shift 2
      ;;
    --body)
      BODY="${2:-}"
      shift 2
      ;;
    --label)
      LABELS+=("${2:-}")
      shift 2
      ;;
    --area)
      AREA="${2:-}"
      shift 2
      ;;
    --status)
      STATUS="${2:-}"
      shift 2
      ;;
    --milestone)
      MILESTONE="${2:-}"
      shift 2
      ;;
    --assignee)
      ASSIGNEE="${2:-}"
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

[[ -n "$TITLE" ]] || { echo "--title is required" >&2; exit 1; }

case "$AREA" in
  Dev|Sync|PFM|Split|Notifications|"Teller agent"|Payments) ;;
  *)
    echo "Invalid --area: $AREA" >&2
    exit 1
    ;;
esac

case "$STATUS" in
  Backlog|"Stand by"|Todo|"In Progress"|Done) ;;
  *)
    echo "Invalid --status: $STATUS" >&2
    exit 1
    ;;
esac

if body_looks_like_spec "$BODY"; then
  updated_labels=()
  while IFS= read -r label; do
    updated_labels+=("$label")
  done < <(append_label_once "spec" "${LABELS[@]}")
  LABELS=("${updated_labels[@]}")
fi

for label in "${LABELS[@]}"; do
  [[ -z "$label" ]] && continue
  ensure_label_exists "$label"
done

create_args=(--title "$TITLE" --project "$PROJECT_TITLE")
if [[ -n "$BODY" ]]; then
  create_args+=(--body "$BODY")
else
  create_args+=(--body "(auto)")
fi

for label in "${LABELS[@]}"; do
  [[ -n "$label" ]] && create_args+=(--label "$label")
done

if [[ -n "$MILESTONE" ]]; then
  create_args+=(--milestone "$MILESTONE")
fi

if [[ -n "$ASSIGNEE" ]]; then
  create_args+=(--assignee "$ASSIGNEE")
fi

ISSUE_URL="$(gh issue create "${create_args[@]}")"
ISSUE_NUMBER="$(echo "$ISSUE_URL" | sed -E 's|.*/issues/([0-9]+)$|\1|')"
[[ "$ISSUE_NUMBER" =~ ^[0-9]+$ ]] || { echo "Failed to parse issue number from URL: $ISSUE_URL" >&2; exit 1; }

PROJECT_JSON="$(gh project list --owner "$PROJECT_OWNER" --format json)"
PROJECT_NUMBER="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .number')"
PROJECT_ID="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .id')"

ITEM_ID="$(gh project item-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json --limit 500 \
  | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')"
[[ -n "$ITEM_ID" ]] || { echo "Failed to resolve project item id for issue URL: $ISSUE_URL" >&2; exit 1; }

FIELDS_JSON="$(gh project field-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json)"
STATUS_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')"
STATUS_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg status "$STATUS" '.fields[] | select(.name=="Status") | .options[] | select(.name==$status) | .id')"
AREA_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')"
AREA_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg area "$AREA" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')"

gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$STATUS_FIELD_ID" --single-select-option-id "$STATUS_OPTION_ID" >/dev/null
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID" >/dev/null

echo "ISSUE_NUMBER=$ISSUE_NUMBER"
echo "ISSUE_URL=$ISSUE_URL"
echo "STATUS=$STATUS"
echo "AREA=$AREA"
echo "LABELS=$(join_labels_csv "${LABELS[@]}")"
