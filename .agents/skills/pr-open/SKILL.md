---
name: pr-open
description: Create or update a GitHub pull request from the current branch by summarizing changes since the base branch; use when the user asks to open or update a PR, generate a PR body, or publish a PR based on git diffs/commits.
metadata:
  short-description: (TITLE optional, ISSUE) Open a pull request with a changes summary
---

# Open Pull Request

## Expected input

- <TITLE> (optional): Title for the pull request.
- <ISSUE_NUMBER>: Issue to be linked to the pull request.

## Objective

Generate a complete summary of **all changes introduced in the current branch**, then open a GitHub Pull Request using that summary.

## Instructions

### Requirements

- Summarize every commit made on the current branch compared to its base branch (default: `main`, fallback: `master`).
- The summary must:
  - Be concise, accurate, and **not lose important technical details**
  - List all relevant changes: added, modified, deleted, or renamed files
  - Consolidate small or noisy commits into logical change groups
  - Clearly explain the impact on the system
  - Highlight breaking changes, migrations, and API adjustments

- Before pushing or creating the PR, the agent must validate:
  - The branch exists locally
  - The user is inside the correct repository
  - The repository has a configured remote
  - There are no unresolved merge conflicts

### Safety

- **Never** include secrets, tokens, or sensitive environment variables in the PR
- **Never** overwrite existing PRs without validation

### Implementation Instructions

The agent **must**:

0. Validate repository state (before any git operations):
   - Confirm the branch exists locally
   - Ensure the user is in the correct repository
   - Verify a remote is configured
   - Check for and resolve any merge conflicts

1. Ensure commits are available on the remote:
   - Run `git push` to push the current branch and all commits to the remote.
   - If the remote branch does not exist, create it with:  
     `git push -u origin <current-branch>`

2. Resolve PR title and issue number:
   - If the user provided `<TITLE>`, use it.
   - If `<TITLE>` is missing, generate it from the current branch name:
     - Replace `-` and `_` with spaces
     - Capitalize the first letter of the generated title
     - Use a portable transformation (macOS/Linux), for example:
       `title="$(printf '%s' "$branch" | tr '_-' '  ' | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"`
     - Do not use `sed 's/^./\U&/'` because BSD `sed` (macOS) may treat `\U` as a literal `U`.
     - Example: `fix-teste-teller` -> `Fix teste teller`
   - If `<ISSUE_NUMBER>` is missing, ask only for the missing issue number before continuing.

3. Run:
   - `git fetch --all`
   - Auto-detect the base branch (prefer `main`, fallback `master`)
   - Use the _remote-tracking_ base branch for comparisons (`origin/<base>`) so comparisons are up-to-date after fetch
   - Compare changes with:
     - Commits unique to the head branch:  
       `git log origin/<base-branch>..HEAD --oneline`
     - File changes as shown by a GitHub PR (merge-base comparison):  
       `git diff --name-status origin/<base-branch>...HEAD`

4. Generate a **structured summary** containing:
   - ## 🛰️ Overview
   - ## 📝 Summary of Changes
   - ## 🛠️ Technical Details
   - ## 📊 Impact Analysis
   - ## ⚠️ Potential Risks
   - ## 🔍 Testing Recommendations

5. Create a GitHub Pull Request using the REST API or GitHub CLI:
   - Use `--body-file -` with a heredoc (or a temp file) to avoid shell interpolation when the body contains backticks or symbols.
   - `gh pr create` does **not** support `--issue`; link issues by adding `Closes #<ISSUE_NUMBER>` in the PR body.

```bash
  gh pr create \
    --title "<TITLE>" \
    --base "<detected-base-branch>" \
    --head "<current-branch>" \
    --body-file - <<'EOF'
<generated summary>

Closes #<ISSUE_NUMBER>
EOF
```

6. If a Pull Request already exists for this branch:
   - Update the existing PR body instead of creating a new one

7. Open the created/updated PR URL in the current cmux workspace:
   - Resolve the PR URL from the current branch:
     - `gh pr view --json url --jq '.url'`
   - Resolve the caller workspace:
     - `cmux identify --json`
     - Parse `caller.workspace_ref` from the JSON output.
   - Open the PR URL in that workspace:
     - `cmux --json browser open "<pr-url>" --workspace <workspace-ref>`
   - If cmux open fails, do not fail PR creation/update; include the failure reason in the final output.

## Output Rules

The agent must return:

- Final Pull Request body
- Other PR details after the body, including:
  - Link to the created/updated PR
  - Pull request title
  - Linked issue numbers
  - The detected base branch
  - The list of commits included in the analysis
  - Cmux open status (`Opened in workspace <workspace-ref>` or `Not opened: <error-reason>`)
