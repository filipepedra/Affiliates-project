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

### Fetch issue content

#### Expected Input
- <number>: Issue's number.

#### Commands (example)

```bash
gh issue view <number> --json body --jq .body
```

### Create issue

### Expected Input
- <title>: Issue's title.
- <label>: Issue's labels.
- <milestone>: Issue's milestone (optional).

#### Guidelines

- Always create in the "teller" Project and set status to "Backlog".

#### Commands (example)

1) Create the issue with title, labels, milestone, and associate to the project:

```bash
gh issue create --title "<title>" --label "<label1>" --label "<label2>" --milestone "<milestone>" --project "teller"
```

2) Set the project item status to Backlog:

```bash
# 1. Find the project item associated with the issue
ISSUE_URL="<issue-url>"
PROJECT_ID=$(gh project list --owner thomaspmach --format json --jq '.projects[] | select(.title=="teller") | .id')
ITEM_ID=$(gh project item-list "$PROJECT_ID" --format json --jq '.items[] | select(.content.url=="'"$ISSUE_URL"'") | .id')

# 2. Update the Status field to Backlog
FIELD_ID=$(gh project field-list "$PROJECT_ID" --format json --jq '.fields[] | select(.name=="Status") | .id')
OPTION_ID=$(gh project field-list "$PROJECT_ID" --format json --jq '.fields[] | select(.name=="Status") | .options[] | select(.name=="Backlog") | .id')

gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" --field-id "$FIELD_ID" --single-select-option-id "$OPTION_ID"
```

Notes:
- Project owner: `thomaspmach`.
- If `gh issue create` returns the issue URL, use that URL directly.

### Edit issue title, labels or milestones

#### Expected Input
- <number>: Issue's number.

#### Commands (example)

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
BODY=$(gh issue view <number> --json body --jq .body)
```

2. Edit body
Follow what user asked to edit

3. Re-send edited body
```bash
gh issue edit <number> --body "<edited_body>"
```
