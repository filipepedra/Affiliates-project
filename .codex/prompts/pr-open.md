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

- Before creating the PR, the agent must validate:
  - The branch exists
  - The user is on the correct repository
  - There are no unresolved merge conflicts
  - The repository has a configured remote

## 2. Implementation Instructions

The agent **must**:

1. Run:
   - \`git fetch --all\`
   - Auto-detect the base branch (prefer \`main\`, fallback \`master\`)
   - Compare changes with:  
     \`git log <base-branch>..HEAD --oneline\`  
     \`git diff --name-status <base-branch>..HEAD\`

2. Generate a **structured summary** containing:
   - ## 🛰️ Overview
   - ## 📝 Summary of Changes
   - ## 🛠️ Technical Details
   - ## 📊 Impact Analysis
   - ## ⚠️ Potential Risks
   - ## 🔍 Testing Recommendations

3. Create a GitHub Pull Request using the REST API or GitHub CLI:
   - title: \`$TITLE\`
   - body: generated summary
   - base: detected base branch
   - head: current branch

4. If a Pull Request already exists for this branch:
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
