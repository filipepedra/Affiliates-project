---
name: pr-review-fix
description: Automate pull request review handling reviewer-by-reviewer by fetching GitHub PR review comments, analyzing each reviewer batch with the pr-comment-analysis rubric, applying only safe and relevant fixes, and returning a consolidated reviewer report. Use when the user wants to fix PR comments automatically.
---

# PR Review Fix

## Overview

Automate end-to-end PR comment triage and implementation.
Run a reviewer loop: fetch comments, analyze, apply safe fixes, and produce a clear final report.

## Instructions

1. Collect comments grouped by reviewer:
   - Always infer PR from current branch with `gh pr view`.
   - Run `python3 .codex/skills/pr-review-fix/scripts/fetch_pr_review_comments.py --format json`.
   - Include inline review comments and top-level review comments marked with `Code Review`.
   - Include bot reviewers and human reviewers.
2. For each reviewer in order:
   - Build reviewer comment block with:
     - comment id/link
     - file path + line
     - full comment text
   - Analyze the full block using `$pr-comment-analysis`.
   - Decide fix candidates automatically.
3. Apply fixes:
   - Apply only comments classified as valid/partially valid with a concrete and low-risk suggested fix.
   - Skip comments when suggestion is equivalent to `No changes needed.`
   - Skip comments requiring major refactor, uncertain product decision, or ambiguous intent.
   - Implement code changes and run focused validation.
4. Record reviewer report entry for every comment:
   - Include whether fixed or skipped and the reason.
5. Return final consolidated report exactly in the required structure.

## Automatic Selection Rules

Select a suggested fix when all conditions are true:
- Analysis says valid or partially valid.
- Suggested fix is actionable and specific.
- Change scope is local to touched files or clearly related modules.
- Expected behavior is testable without speculative requirements.

Do not auto-apply when any condition is true:
- Needs product decision or business-rule confirmation.
- Requires wide refactor unrelated to the PR intent.
- Conflicts with existing architecture constraints.
- Comment is unclear, contradictory, or not reproducible.

When in doubt, skip and explain clearly in report.

## Required Report Format

Use this structure in the final response:

```markdown
## Reviewer <name>

### 1: <comment summary>

#### Comment
<full comment content>

#### Fix
<what was changed, or "Skipped: <reason>">

---
```

Keep implementation details concise but concrete (files/functions changed).

## Execution Notes

- Prefer implementing fixes directly in this run.
- Run targeted checks after each reviewer batch or grouped by impacted area.
- If no safe fix is applicable for a reviewer, still include that reviewer and mark all items as skipped with reasons.
- If no PR comments exist, return a short report stating no reviewer comments were found.
