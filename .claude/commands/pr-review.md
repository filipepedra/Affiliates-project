---
allowed-tools: Bash(gh pr comment:*), Bash(gh pr diff:*), Bash(gh pr view:*)
description: Review a pull request
---

Perform a comprehensive code review using subagents for key areas:

- code-quality-reviewer
- performance-reviewer
- test-coverage-reviewer
- documentation-accuracy-reviewer
- security-code-reviewer

Instruct each to only provide noteworthy feedback. Once they finish, review the feedback and post only the feedback that you also deem noteworthy.

Use the repository's CLAUDE.md for guidance on style and conventions.
Be constructive and helpful in your feedback.

Use the `gh pr comment` command exactly once to post the final consolidated review. Do NOT post test messages, intermediate results, or raw file contents.
