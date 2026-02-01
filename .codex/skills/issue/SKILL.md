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

To check labels/milestones before editing or creating issue:
```bash
gh label list --json name | jq -r '.[].name'
gh milestone list --json title | jq -r '.[].title'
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
- <label>: Issue's labels.
- <milestone>: Issue's milestone (optional).

#### Guidelines

- Always create in the "Teller" Project and set status to "Backlog".

#### Commands

Create the issue, attach it to the project, and set status to Backlog in one flow:

```bash
# 1. Create the issue and capture the URL
ISSUE_URL=$(gh issue create --title "<title>" --label "<label1>" --label "<label2>" --milestone "<milestone>" --project "Teller" --body "(auto)")

# 2. Resolve project + item
PROJECT_JSON=$(gh project list --owner thomaspmach --format json)
PROJECT_NUMBER=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .number')
PROJECT_ID=$(echo "$PROJECT_JSON" | jq -r '.projects[] | select(.title=="Teller") | .id')
ITEM_ID=$(gh project item-list "$PROJECT_NUMBER" --owner thomaspmach --format json --limit 200 | jq -r '.items[] | select(.content.url=="'"$ISSUE_URL"'") | .id')

# 3. Resolve Status field + Backlog option (single API call)
FIELDS_JSON=$(gh project field-list "$PROJECT_NUMBER" --owner thomaspmach --format json)
FIELD_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .id')
OPTION_ID=$(echo "$FIELDS_JSON" | jq -r '.fields[] | select(.name=="Status") | .options[] | select(.name=="Backlog") | .id')

# 4. Update item status
gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$FIELD_ID" --single-select-option-id "$OPTION_ID"
```

Notes:
- Project owner: `thomaspmach`.
- If `gh issue create` returns the issue URL, use that URL directly.

### Edit issue title, labels or milestones

#### Expected Input
- <number>: Issue's number.

#### Commands

- Edit title/labels/milestone:

```bash
gh issue edit <number> --title "<new-title>" --add-label "<label>" --remove-label "<label>" --milestone "<milestone>"
```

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
