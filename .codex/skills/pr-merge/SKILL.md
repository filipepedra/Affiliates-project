---
name: pr-merge
description: Merge a GitHub pull request from the current branch and clean up the remote branch.
metadata:
  short-description: Merge PR from current branch
---

# Merge Pull Request

## Objective
Do the correct procedure to merge a GitHub pull request from the current branch using the same merge strategy as GitHub's "Merge pull request" button (`--merge`), then delete the remote branch.

## General Guidelines
- Only go to the next step after finishing the current one.

## Instructions

1. Run `$code-quality`.

2. Run `$commit`.
- Don't ask for any user's confirmation.
- Use the generated commit message.
- Push branch.

3. Get PR info from current branch.
- Run:
  - `gh pr view --json number,title,mergeable,mergeStateStatus,headRefName,baseRefName,closingIssuesReferences --jq '.'`
  - If `gh pr view` fails, stop execution and report: "No open PR found for the current branch."
- Save:
  - PR number
  - PR title
  - head branch name
  - base branch name
  - linked closing issues (`closingIssuesReferences`)
- From `closingIssuesReferences`, collect for each issue:
  - issue number
  - issue title

4. Check mergeability status (GitHub-like pre-check).
- Re-check mergeability up to 6 times (5s interval):
  - `gh pr view --json mergeable --jq '.mergeable'`
- At each retry:
  - If result is `MERGEABLE`, continue to next step.
  - If result is `CONFLICTING`, stop execution and report:
    - "PR has conflicts with base branch and cannot be merged automatically."
  - If result is `UNKNOWN`, wait 5 seconds and retry.
- If result is not `MERGEABLE` after all retries, stop execution and report current status.

5. Merge PR using `--merge`.
- `gh pr merge <pr-number> --merge`

6. Delete remote branch (current local branch name).
- `git push origin --delete "$(git branch --show-current)"`

## Output Rules

Return exactly this structure:

**Merged Pull Request**
- Name: `<pr-title>`
- Number: `<pr-number>`
- Base branch: `<base-branch>`
- Head branch: `<head-branch>`

**Linked Closing Issues**
- If linked issues exist, list each one as:
  - `#<issue-number> - <issue-title>`
- If there are no linked issues, write:
  - `No linked closing issues`

**Branch Cleanup**
- Remote branch deleted: `<branch-name>`
