---
description: Open a pull request with changes summary
argument-hint: TITLE=<title>
---

Generate a complete summary of **all changes introduced in the current branch**, then open a GitHub Pull Request using that summary.

## 1. Requirements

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

## 2. Implementation Instructions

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

2. Run:
   - `git fetch --all`
   - Auto-detect the base branch (prefer `main`, fallback `master`)
   - Use the *remote-tracking* base branch for comparisons (`origin/<base>`) so comparisons are up-to-date after fetch
   - Compare changes with:  
     - Commits unique to the head branch:  
       `git log origin/<base-branch>..HEAD --oneline`
     - File changes as shown by a GitHub PR (merge-base comparison):  
       `git diff --name-status origin/<base-branch>...HEAD`

3. Generate a **structured summary** containing:
   - ## 🛰️ Overview
   - ## 📝 Summary of Changes
   - ## 🛠️ Technical Details
   - ## 📊 Impact Analysis
   - ## ⚠️ Potential Risks
   - ## 🔍 Testing Recommendations

4. Create a GitHub Pull Request using the REST API or GitHub CLI:
   - title: `$TITLE`
   - body: generated summary
   - base: detected base branch
   - head: current branch

5. If a Pull Request already exists for this branch:
   - Update the existing PR body instead of creating a new one

## 3. Output Format

The agent must return:

- The final Pull Request body  
- The link to the created/updated PR  
- The detected base branch  
- The list of commits included in the analysis  

## 4. Safety

- **Never** include secrets, tokens, or sensitive environment variables in the PR  
- **Never** overwrite existing PRs without validation  
