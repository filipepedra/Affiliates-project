#!/usr/bin/env bash

set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  create_subissues.sh --parent <number> --spec-file <path-to-json>

Spec JSON format (array):
[
  {
    "title": "Child issue title",
    "body": "Optional body",
    "labels": ["feature"],
    "status": "Backlog",
    "area": "Dev",
    "milestone": "Optional milestone",
    "assignee": "Optional username"
  }
]
EOF
}

PARENT_NUMBER=""
SPEC_FILE=""
PROJECT_OWNER="thomaspmach"
PROJECT_TITLE="Teller"
DEFAULT_STATUS="Backlog"
DEFAULT_AREA="Dev"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --parent)
      PARENT_NUMBER="${2:-}"
      shift 2
      ;;
    --spec-file)
      SPEC_FILE="${2:-}"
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

if [[ -z "$PARENT_NUMBER" || -z "$SPEC_FILE" ]]; then
  usage >&2
  exit 1
fi

if [[ ! -f "$SPEC_FILE" ]]; then
  echo "Spec file not found: $SPEC_FILE" >&2
  exit 1
fi

jq -e 'type == "array" and length > 0' "$SPEC_FILE" >/dev/null

PARENT_ID="$(gh issue view "$PARENT_NUMBER" --json id --jq '.id')"

PROJECT_JSON="$(gh project list --owner "$PROJECT_OWNER" --format json)"
PROJECT_NUMBER="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .number')"
PROJECT_ID="$(echo "$PROJECT_JSON" | jq -r --arg title "$PROJECT_TITLE" '.projects[] | select(.title==$title) | .id')"
FIELDS_JSON="$(gh project field-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json)"

STATUS_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')"
AREA_FIELD_ID="$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')"

count="$(jq 'length' "$SPEC_FILE")"
for ((i=0; i<count; i++)); do
  title="$(jq -r ".[$i].title // empty" "$SPEC_FILE")"
  body="$(jq -r ".[$i].body // \"\"" "$SPEC_FILE")"
  status="$(jq -r ".[$i].status // \"$DEFAULT_STATUS\"" "$SPEC_FILE")"
  area="$(jq -r ".[$i].area // \"$DEFAULT_AREA\"" "$SPEC_FILE")"
  milestone="$(jq -r ".[$i].milestone // empty" "$SPEC_FILE")"
  assignee="$(jq -r ".[$i].assignee // empty" "$SPEC_FILE")"

  if [[ -z "$title" ]]; then
    echo "Item $i has empty title" >&2
    exit 1
  fi

  case "$status" in
    Backlog|"Stand by"|Todo|"In Progress"|Done) ;;
    *)
      echo "Item $i has invalid status: $status" >&2
      exit 1
      ;;
  esac

  case "$area" in
    Dev|Sync|PFM|Split|Notifications|"Teller agent"|Payments) ;;
    *)
      echo "Item $i has invalid area: $area" >&2
      exit 1
      ;;
  esac

  mapfile -t labels < <(jq -r ".[$i].labels[]? // empty" "$SPEC_FILE")
  label_args=()
  for label in "${labels[@]}"; do
    label_args+=(--label "$label")
  done

  extra_args=()
  if [[ -n "$milestone" ]]; then
    extra_args+=(--milestone "$milestone")
  fi
  if [[ -n "$assignee" ]]; then
    extra_args+=(--assignee "$assignee")
  fi

  ISSUE_URL="$(gh issue create \
    --title "$title" \
    --body "$body" \
    --project "$PROJECT_TITLE" \
    "${label_args[@]}" \
    "${extra_args[@]}")"

  ISSUE_NUMBER="$(echo "$ISSUE_URL" | sed -E 's|.*/issues/([0-9]+)$|\1|')"
  [[ "$ISSUE_NUMBER" =~ ^[0-9]+$ ]] || { echo "Failed to parse issue number from URL: $ISSUE_URL" >&2; exit 1; }
  ISSUE_ID="$(gh issue view "$ISSUE_NUMBER" --json id --jq '.id')"

  ITEM_ID="$(gh project item-list "$PROJECT_NUMBER" --owner "$PROJECT_OWNER" --format json --limit 500 \
    | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')"
  [[ -n "$ITEM_ID" ]] || { echo "Failed to resolve project item id for issue URL: $ISSUE_URL" >&2; exit 1; }

  STATUS_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg status "$status" '.fields[] | select(.name=="Status") | .options[] | select(.name==$status) | .id')"
  AREA_OPTION_ID="$(echo "$FIELDS_JSON" | jq -r --arg area "$area" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')"
  [[ -n "$STATUS_OPTION_ID" ]] || { echo "Failed to resolve Status option id: $status" >&2; exit 1; }
  [[ -n "$AREA_OPTION_ID" ]] || { echo "Failed to resolve Area option id: $area" >&2; exit 1; }

  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$STATUS_FIELD_ID" --single-select-option-id "$STATUS_OPTION_ID" >/dev/null
  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID" >/dev/null

  gh api graphql -f query='
mutation($issueId:ID!, $subIssueId:ID!) {
  addSubIssue(input:{issueId:$issueId, subIssueId:$subIssueId}) {
    issue { number }
  }
}' -f issueId="$PARENT_ID" -f subIssueId="$ISSUE_ID" >/dev/null

  echo "Created and linked sub-issue: #$ISSUE_NUMBER ($ISSUE_URL)"
done
