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
- Maintain a second automatic label named `spec` based on the issue body: apply it when the body looks like a structured spec, and remove it when the body no longer matches that rule.
- Treat a body as a structured spec only when it has at least two non-empty lines and includes clear structure such as a Markdown heading, bullet list, numbered list, checklist, blockquote, or fenced code block.
- Do not treat empty bodies, `(auto)`, or short free-form text without structure as a spec.
- The `spec` label must follow the same existence validation as any other label. If `spec` is needed but missing, ask the user whether to create it or replace it before proceeding; the helper scripts enforce this by exiting with an error so the caller can stop and ask.
- Always fill the custom field `Area` for project items. Allowed values: `Dev`, `Sync`, `PFM`, `Split`, `Notifications`, `Teller agent`, `Payments`.
- Infer `Area` from the issue title/body and user context. If it is unclear, use `Dev` as default.
- Default internal engineering work to `Dev`, including changes to skills, commands, workflows, PR tooling, automation, `plan-execute`, `pr-review-fix`, or subagent orchestration. Use `Teller agent` only for work on the Teller agent product/domain itself, not for internal development tooling.
- Support an optional `assign` parameter for create/edit flows. Default it to empty when the user does not provide it.
- Support an optional `milestone` parameter for create/edit flows. Default it to empty when the user does not provide it.
- Support an optional `status` parameter for create/edit flows. Default it to `Backlog` when the user does not provide it.
- Support an optional `relationship` parameter for relationship flows. For backward compatibility, also accept `relashionship` as an alias.
- Support optional sub-issue operations (`parent_issue`, `sub_issues`) for linking an issue hierarchy.
- For relationship and sub-issue updates, use `gh api graphql` mutations on issues (`addBlockedBy`, `removeBlockedBy`, `addSubIssue`, `removeSubIssue`, `reprioritizeSubIssue`) after resolving issue node IDs.
- Do not attempt to edit relationships through `gh project item-edit`; use issue relationship mutations instead.

To check labels/milestones before editing or creating issue:

```bash
gh label list --limit 200 --json name | jq -r '.[].name'
gh api repos/<owner>/<repo>/milestones --paginate --jq '.[].title'
```

Example for safe auto-label selection when label is omitted:

```bash
ALLOWED_LABELS=(bug improvement fix documentation feature refactor)
mapfile -t EXISTING_LABELS < <(gh label list --limit 200 --json name | jq -r '.[].name')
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
- <relationship>: Optional relationship action.
- <related_issue>: Related issue number used by dependency relationships (optional).
- <parent_issue>: Parent issue number used for sub-issue linking (optional).
- <sub_issues>: Optional list of child issue numbers/titles when creating and linking sub-issues.

#### Guidelines

- Always create in the "Teller" Project and fill `Area`.
- When optional metadata is omitted on create, ask in this exact order: `Assign` -> `Status` -> `Milestone`.
- Resolve and finalize `ASSIGN_VALUE` first, then `STATUS_VALUE`, then `MILESTONE_VALUE` before running the create script.
- Do not reorder these prompts.
- When `assign` is omitted on create, first resolve `GITHUB_USER` from `.env` using:
  ```bash
  GITHUB_USER="$(grep -E '^GITHUB_USER=' .env | cut -d= -f2-)"
  ```
- If `GITHUB_USER` is set, ask this exact question before defaulting to no assignee: `Do you want me to assign this issue to \`<GITHUB_USER>\`?`
- If `GITHUB_USER` is set and using `request_user_input`, present `Yes` as the recommended option for this question.
- If `GITHUB_USER` is missing or empty, ask whether the user wants to set an assignee and request the GitHub username manually when needed.
- When `status` is omitted on create, ask this exact question first: `Which project status should I set for this issue?`
- When using `request_user_input` for that question, always pass the status options in this exact order and do not reorder them: `Backlog (Recommended)`, `Todo`, `In Progress`.
- If `request_user_input` is not used, preserve that same display order in the chat question: `Backlog`, `Todo`, `In Progress`.
- If the user chooses none of the listed options, ask for the status manually and enforce one of: `Backlog`, `Stand by`, `Todo`, `In Progress`, `Done`.
- If the user does not provide a valid status, default to `Backlog`.
- When `milestone` is omitted on create, ask this exact question first: `Which milestone should I set for this issue?`
- For that question, list available milestone titles as options from `gh api repos/<owner>/<repo>/milestones --paginate --jq '.[].title'`.
- When using `request_user_input` for milestone selection, include `No milestone` as the first and recommended option.
- If milestone listing fails, ask for the milestone title manually and keep the option to skip milestone selection.

#### Commands

Use the helper script:

```bash
# Resolve STATUS_VALUE, ASSIGN_VALUE and MILESTONE_VALUE using the guideline questions first.
# Then run:
.agents/skills/issue/scripts/create_issue_with_project_fields.sh \
  --title "<title>" \
  --body "(auto)" \
  --label "<label1>" \
  --label "<label2>" \
  --area "${AREA_VALUE:-Dev}" \
  --status "${STATUS_VALUE:-Backlog}" \
  ${MILESTONE_VALUE:+--milestone "$MILESTONE_VALUE"} \
  ${ASSIGN_VALUE:+--assignee "$ASSIGN_VALUE"}
```

Notes:

- Project owner: `thomaspmach`.
- `AREA_VALUE` must be one of: `Dev`, `Sync`, `PFM`, `Split`, `Notifications`, `Teller agent`, `Payments`.
- `STATUS_VALUE` must be one of: `Backlog`, `Stand by`, `Todo`, `In Progress`, `Done`.
- Keep `ASSIGN_VALUE` empty when no assignee is requested.
- If the user wants self-assignment, extract only `GITHUB_USER` from `.env` with `grep -E '^GITHUB_USER=' .env | cut -d= -f2-`.
- Keep `MILESTONE_VALUE` empty when no milestone is requested.
- The create helper automatically appends the `spec` label when the provided body matches the structured-spec rule.
- Script output includes `ISSUE_NUMBER`, `ISSUE_URL`, `STATUS`, `AREA`, and `LABELS` for final chat formatting.

#### Chat output format (required after creating issue)

Always reply in this exact structure (without extra lines before/after):

```text
Issue created successfully: #<number>

URL: <issue-url>
Title: <title>
Project: Teller
Labels: <comma-separated-labels>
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

#### Commands

```bash
.agents/skills/issue/scripts/edit_issue_project_fields.sh \
  --issue <number> \
  ${STATUS_VALUE:+--status "$STATUS_VALUE"} \
  ${AREA_VALUE:+--area "$AREA_VALUE"}
```

Notes:

- Project owner: `thomaspmach`.
- Define `STATUS_VALUE` and/or `AREA_VALUE` before running the script.
- If only one field is requested, update only that one.

### Edit issue relationships and sub-issues

#### Expected Input

- <number>: Source issue number.
- <relationship>/<relashionship>: Relationship action (optional).
- <related_issue>: Related issue number for dependency operations (optional).
- <parent_issue>: Parent issue number for hierarchy operations (optional).
- <sub_issues>: Optional list of child issue numbers to attach to a parent.

#### Supported values for `relationship`

- `blocked_by`: `<number>` is blocked by `<related_issue>`.
- `blocks`: `<number>` blocks `<related_issue>`.
- `remove_blocked_by`: remove blocked-by relationship from `<number>` to `<related_issue>`.
- `remove_blocks`: remove blocks relationship from `<number>` to `<related_issue>`.
- `parent`: attach `<number>` as sub-issue of `<parent_issue>`.
- `remove_parent`: detach `<number>` from the current parent.

#### Commands

Use the helper script:

```bash
# Example: issue #410 blocked by #402
.agents/skills/issue/scripts/manage_issue_relationship.sh --issue 410 --action blocked_by --related 402

# Example: issue #410 blocks #402
.agents/skills/issue/scripts/manage_issue_relationship.sh --issue 410 --action blocks --related 402

# Example: attach #410 as sub-issue of #300
.agents/skills/issue/scripts/manage_issue_relationship.sh --issue 410 --action parent --parent 300
```

### Create sub-issues in one flow (optional)

#### Expected Input

- <parent_issue>: Parent issue number.
- <sub_issues>: List of child issue definitions (title required; labels/body optional).
- <area>/<status>/<milestone>/<assign>: Same optional metadata used by standard create flow.

#### Flow

1. Resolve the parent issue URL and node ID.
2. Create each child issue with `gh issue create`.
3. Set `Status` and `Area` for each created child project item.
4. Attach each created child to the parent with `addSubIssue`.
5. Return parent + children summary with issue numbers and URLs.

#### Commands

Use the helper script with a JSON spec file:

```bash
.agents/skills/issue/scripts/create_subissues.sh --parent 300 --spec-file /tmp/subissues.json
```

Spec format (`/tmp/subissues.json`):

```json
[
  {
    "title": "Implement split summary endpoint",
    "body": "Acceptance criteria:\n- ...",
    "labels": ["feature"],
    "status": "Backlog",
    "area": "Split",
    "milestone": "",
    "assignee": ""
  }
]
```

### Edit issue body

#### Expected Input

- <number>: Issue's number.

#### Guidelines

There is no command to partially edit the body. You must **fetch the full body**, edit it, and send it back.
After every body edit, sync the automatic `spec` label so it reflects the updated content.

#### Commands (example)

1. Fetch the current body

```bash
BODY=$(gh issue view <number> --json body --template "{{.body}}")
```

2. Edit body
   Create and edit a temporary file with the updated body content under `${TMPDIR}` or `/tmp`

3. Re-send edited body

```bash
gh issue edit <number> --body-file "<tmp_path_to_edited_body_file>"
```

4. Sync the automatic `spec` label

```bash
.agents/skills/issue/scripts/sync_issue_spec_label.sh \
  --issue <number> \
  --body-file "<tmp_path_to_edited_body_file>"
```

5. Delete the temporary file after the edit completes
