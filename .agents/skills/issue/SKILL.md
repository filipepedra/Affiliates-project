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
- Always fill the custom field `Area` for project items. Allowed values: `Dev`, `Sync`, `PFM`, `Split`, `Notifications`, `Teller agent`, `Payments`.
- Infer `Area` from the issue title/body and user context. If it is unclear, use `Dev` as default.
- Default internal engineering work to `Dev`, including changes to skills, commands, workflows, PR tooling, automation, `plan-execute`, `pr-review-fix`, or subagent orchestration. Use `Teller agent` only for work on the Teller agent product/domain itself, not for internal development tooling.
- Support an optional `assign` parameter for create/edit flows. Default it to empty when the user does not provide it.
- Support an optional `milestone` parameter for create/edit flows. Default it to empty when the user does not provide it.
- When creating an issue and `assign` is omitted, ask whether the user wants the issue assigned to them using this exact question: `Do you want me to assign this issue to you using \`GITHUB_USER\` from \`.env\`?` Prefer `request_user_input` when available.
- If the user answers yes, read `GITHUB_USER` from `.env` and use that value as the assignee. If `GITHUB_USER` is missing or empty, ask the user for the GitHub username before proceeding.
- When creating an issue and `milestone` is omitted, ask whether the user wants to set a milestone using this exact question: `Do you want me to add a milestone to this issue?` Prefer `request_user_input` when available.
- If the user answers yes, list available milestones and ask which one to use.
- For milestone listing, use `gh api repos/<owner>/<repo>/milestones --paginate --jq '.[].title'`. If it fails, ask for the milestone title manually.

To check labels/milestones before editing or creating issue:
```bash
gh label list --json name | jq -r '.[].name'
gh api repos/<owner>/<repo>/milestones --paginate --jq '.[].title'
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
- <assign>: GitHub assignee username (optional; default: empty).

#### Guidelines

- Always create in the "Teller" Project, set status to "Backlog", and fill `Area`.
- When `assign` is omitted on create, ask this exact question before defaulting to no assignee: `Do you want me to assign this issue to you using \`GITHUB_USER\` from \`.env\`?`
- If the answer is yes, resolve the username from `GITHUB_USER` in `.env`.
- When `milestone` is omitted on create, ask this exact question before defaulting to no milestone: `Do you want me to add a milestone to this issue?`
- If the answer is yes, resolve/select a valid milestone title before creating the issue.

#### Commands

Create the issue, attach it to the project, and set status to Backlog in one flow:

```bash
# 1. Resolve optional assignee
ASSIGN_VALUE="${ASSIGN_VALUE:-}"
# If ASSIGN_VALUE is empty, ask exactly:
# "Do you want me to assign this issue to you using `GITHUB_USER` from `.env`?"
# If the answer is yes, load GITHUB_USER from .env:
# ASSIGN_VALUE=$(grep -E '^GITHUB_USER=' .env | tail -n1 | cut -d= -f2-)

# 2. Resolve optional milestone
MILESTONE_VALUE="${MILESTONE_VALUE:-}"
# If MILESTONE_VALUE is empty, ask exactly:
# "Do you want me to add a milestone to this issue?"
# If the answer is yes, list milestones and ask the user to pick one.
# gh api repos/<owner>/<repo>/milestones --paginate --jq '.[].title'
# If listing fails, ask for the milestone title directly.

ASSIGNEE_ARGS=()
if [ -n "$ASSIGN_VALUE" ]; then
  ASSIGNEE_ARGS=(--assignee "$ASSIGN_VALUE")
fi

MILESTONE_ARGS=()
if [ -n "$MILESTONE_VALUE" ]; then
  MILESTONE_ARGS=(--milestone "$MILESTONE_VALUE")
fi

# 3. Create the issue and capture the URL
ISSUE_URL=$(gh issue create --title "<title>" --label "<label1>" --label "<label2>" --project "Teller" --body "(auto)" "${MILESTONE_ARGS[@]}" "${ASSIGNEE_ARGS[@]}")

# 4. Resolve project + item
PROJECT_JSON=$(gh project list --owner thomaspmach --format json)
PROJECT_NUMBER=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .number')
PROJECT_ID=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .id')
ITEM_ID=$(gh project item-list "$PROJECT_NUMBER" --owner thomaspmach --format json --limit 500 | jq -r --arg url "$ISSUE_URL" '.items[] | select(.content.url==$url) | .id')

# 5. Define area value (infer from title/body/user context; default to Dev when unclear)
AREA_VALUE="${AREA_VALUE:-Dev}"
case "$AREA_VALUE" in
  Dev|Sync|PFM|Split|Notifications|"Teller agent"|Payments) ;;
  *) echo "Invalid AREA_VALUE: $AREA_VALUE" >&2; exit 1 ;;
esac

# 6. Resolve fields and options (single API call)
FIELDS_JSON=$(gh project field-list "$PROJECT_NUMBER" --owner thomaspmach --format json)
FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')
OPTION_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .options[] | select(.name=="Backlog") | .id')
AREA_FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Area") | .id')
AREA_OPTION_ID=$(echo "$FIELDS_JSON" | jq -r --arg area "$AREA_VALUE" '.fields[] | select(.name=="Area") | .options[] | select(.name==$area) | .id')

# 7. Update item status
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$FIELD_ID" --single-select-option-id "$OPTION_ID"

# 8. Update item area
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$AREA_FIELD_ID" --single-select-option-id "$AREA_OPTION_ID"
```

Notes:
- Project owner: `thomaspmach`.
- If `gh issue create` returns the issue URL, use that URL directly.
- `AREA_VALUE` must be one of: `Dev`, `Sync`, `PFM`, `Split`, `Notifications`, `Teller agent`, `Payments`.
- Keep `ASSIGN_VALUE` empty when no assignee is requested.
- If the user wants self-assignment, source the username from `GITHUB_USER` in `.env`.
- Keep `MILESTONE_VALUE` empty when no milestone is requested.

#### Chat output format (required after creating issue)

Always reply in this exact structure (without extra lines before/after):

```text
Issue created successfully: #<number>

Title: <title>
Project: Teller
Label: <label>
Status: <status>
Area: <area>
Milestone: <milestone-or-empty>
Assignee: <assign-or-empty>
```

### Edit issue title, labels, milestones or assignee

#### Expected Input
- <number>: Issue's number.
- <assign>: GitHub assignee username to add/remove (optional).

#### Commands

- Edit title/labels/milestone/assignee:

```bash
gh issue edit <number> --title "<new-title>" --add-label "<label>" --remove-label "<label>" --milestone "<milestone>" --add-assignee "<user>" --remove-assignee "<user>"
```

### Edit project fields (Status and Area)

#### Expected Input
- <number>: Issue's number.
- <status>: Project `Status` value (optional).
- <area>: Project `Area` value (optional).

#### Guidelines

- Use this flow when the user asks to change issue `Status` or `Area`.
- `Status` must always be one of: `Backlog`, `Stand by`, `Todo`, `In Progress`, `Done`.
- `Area` must always be one of: `Dev`, `Sync`, `PFM`, `Split`, `Notifications`, `Teller agent`, `Payments`.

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
    Dev|Sync|PFM|Split|Notifications|"Teller agent"|Payments) ;;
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
