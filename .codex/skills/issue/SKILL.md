---
name: issue
description: Create, edit, and fetch Github issues using the Github CLI. Use when the user asks to create Github issues for the Teller project, set title/labels, edit issue title/labels/body or fetch.
metadata:
  short-description: Manage issues in Github
---

# Issue

## Objective

Explain the correct flow for creating, editing and fetching issues using the Github CLI (gh), following Teller project rules.

## Instructions

- Always verify that each requested label and milestone exists before creating or editing an issue.
- If any label or milestone does not exist, ask the user whether to create it or replace it with an existing one, then proceed based on their choice.
- If the user does not provide a label, choose one automatically from this allowed set: `bug`, `improvement`, `fix`, `documentation`, `feature`, `refactor`.
- Auto-selected labels must follow the same existence validation as user-provided labels before create/edit commands.
- When auto-selecting, pick from the intersection of the allowed set and existing repository labels.
- If no allowed label exists in the repository, ask the user whether to create one of the allowed labels or replace it with an existing label, then proceed based on their choice.
- Always fill the custom field `Area` for project items. Allowed values: `Dev`, `Sync`, `PFM`, `Couples`, `Notifications`, `Teller agent`, `Payments`.
- Infer `Area` from the issue title/body and user context. If it is unclear, use `Dev` as default.
- Default internal engineering work to `Dev`, including changes to skills, commands, workflows, PR tooling, automation, `plan-execute`, `pr-review-fix`, or subagent orchestration. Use `Teller agent` only for work on the Teller agent product/domain itself, not for internal development tooling.

To check labels/milestones before editing or creating issue:
```bash
gh label list --json name | jq -r '.[].name'
gh milestone list --json title | jq -r '.[].title'
```

Example for safe auto-label selection when label is omitted:
```bash
ALLOWED_LABELS=(bug improvement fix documentation feature refactor)
mapfile -t EXISTING_LABELS < <(gh label list --json name | jq -r '.[].name')
AUTO_LABEL=""
for candidate in "${ALLOWED_LABELS[@]}"; do
  if printf '%s\n' "${EXISTING_LABELS[@]}" | grep -Fxq "$candidate"; then
    AUTO_LABEL="$candidate"
    break
  fi
done
# If AUTO_LABEL is empty, ask the user to create/replace before proceeding.
```

### Fetch issue content

#### Expected Input
- <number>: Issue's number.

#### Commands

```bash
gh issue view <number> --json body --template "{{.body}}"
```

### Create issue

#### Expected Input
- <title>: Issue's title.
- <label>: Issue's labels (optional; auto-assign if omitted).
- <area>: Project custom field `Area` (optional; infer and fill if omitted).
- <status>: Project custom field `Status` (optional; default: `Backlog`).
- <milestone>: Issue's milestone (optional).

#### Guidelines

- Always create in the "Teller" Project, set status to "Backlog", and fill `Area`.

#### Commands

Create the issue, attach it to the project, and set status to Backlog in one flow:

```bash
# 1. Create the issue and capture the URL
ISSUE_URL=$(gh issue create --title "<title>" --label "<label1>" --label "<label2>" --milestone "<milestone>" --project "Teller" --body "(auto)")

# 2. Resolve project + item
PROJECT_JSON=$(gh project list --owner thomaspmach --format json)
PROJECT_NUMBER=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .number')
PROJECT_ID=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .id')
ITEM_ID=$(gh project item-list "$PROJECT_NUMBER" --owner thomaspmach --format json --limit 500 | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')

# 3. Define area value (infer from title/body/user context; default to Dev when unclear)
AREA_VALUE="${AREA_VALUE:-Dev}"
case "$AREA_VALUE" in
  Dev|Sync|PFM|Couples|Notifications|"Teller agent"|Payments) ;;
  *) echo "Invalid AREA_VALUE: $AREA_VALUE" >&2; exit 1 ;;
esac

# 4. Resolve fields and options (single API call)
FIELDS_JSON=$(gh project field-list "$PROJECT_NUMBER" --owner thomaspmach --format json)
FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')
OPTION_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .options[] | select(.name=="Backlog") | .id')
AREA_FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')
AREA_OPTION_ID=$(echo "$FIELDS_JSON" | jq -r --arg area "$AREA_VALUE" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')

# 5. Update item status
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$FIELD_ID" --single-select-option-id "$OPTION_ID"

# 6. Update item area
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID"
```

Notes:
- Project owner: `thomaspmach`.
- If `gh issue create` returns the issue URL, use that URL directly.
- `AREA_VALUE` must be one of: `Dev`, `Sync`, `PFM`, `Couples`, `Notifications`, `Teller agent`, `Payments`.

#### Chat output format (required after creating issue)

Always reply in this exact structure (without extra lines before/after):

```text
Issue created successfully: #<number>

Title: <title>
Project: Teller
Label: <label>
Status: <status>
Area: <area>
```

### Edit issue title, labels or milestones

#### Expected Input
- <number>: Issue's number.

#### Commands

- Edit title/labels/milestone:

```bash
gh issue edit <number> --title "<new-title>" --add-label "<label>" --remove-label "<label>" --milestone "<milestone>"
```

### Edit project fields (Status and Area)

#### Expected Input
- <number>: Issue's number.
- <status>: Project `Status` value (optional).
- <area>: Project `Area` value (optional).

#### Guidelines

- Use this flow when the user asks to change issue `Status` or `Area`.
- `Status` must always be one of: `Backlog`, `Stand by`, `Todo`, `In Progress`, `Done`.
- `Area` must always be one of: `Dev`, `Sync`, `PFM`, `Couples`, `Notifications`, `Teller agent`, `Payments`.

#### Commands (example)

```bash
ISSUE_URL=$(gh issue view <number> --json url --jq '.url')
PROJECT_JSON=$(gh project list --owner thomaspmach --format json)
PROJECT_NUMBER=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .number')
PROJECT_ID=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .id')
ITEM_ID=$(gh project item-list "$PROJECT_NUMBER" --owner thomaspmach --format json --limit 500 | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')
FIELDS_JSON=$(gh project field-list "$PROJECT_NUMBER" --owner thomaspmach --format json)

# Update only requested fields
if [ -n "$STATUS_VALUE" ]; then
  case "$STATUS_VALUE" in
    Backlog|"Stand by"|Todo|"In Progress"|Done) ;;
    *) echo "Invalid STATUS_VALUE: $STATUS_VALUE" >&2; exit 1 ;;
  esac
  STATUS_FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')
  STATUS_OPTION_ID=$(echo "$FIELDS_JSON" | jq -r --arg status "$STATUS_VALUE" '.fields[] | select(.name=="Status") | .options[] | select(.name==$status) | .id')
  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$STATUS_FIELD_ID" --single-select-option-id "$STATUS_OPTION_ID"
fi

if [ -n "$AREA_VALUE" ]; then
  case "$AREA_VALUE" in
    Dev|Sync|PFM|Couples|Notifications|"Teller agent"|Payments) ;;
    *) echo "Invalid AREA_VALUE: $AREA_VALUE" >&2; exit 1 ;;
  esac
  AREA_FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')
  AREA_OPTION_ID=$(echo "$FIELDS_JSON" | jq -r --arg area "$AREA_VALUE" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')
  gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID"
fi
```

Notes:
- Project owner: `thomaspmach`.
- Define `STATUS_VALUE` and/or `AREA_VALUE` before resolving option IDs.
- If only one field is requested, update only that one.

### Edit issue body

#### Expected Input
- <number>: Issue's number.

#### Guidelines
There is no command to partially edit the body. You must **fetch the full body**, edit it, and send it back.

#### Commands (example)

1. Fetch the current body
```bash
BODY=$(gh issue view <number> --json body --template "{{.body}}")
```

2. Edit body
Create and edit a temporary file with the updated body content

3. Re-send edited body
```bash
gh issue edit <number> --body-file "<path_to_edited_body_file>"
```

4. Delete the temporary file after the edit completes
