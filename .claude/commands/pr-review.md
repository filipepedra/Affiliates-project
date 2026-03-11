---
allowed-tools: Bash(gh pr comment:*), Bash(gh pr diff:*), Bash(gh pr view:*)
description: Review a pull request
---

# PR Review

## Objective

Perform a codereview in these areas code-quality, performance, test-coverage, documentation and security.

## Rules

- IMPORTANT: to post the review, use `gh pr comment` exactly once with the final consolidated feedback. Do NOT use `gh pr review`. Do NOT post test messages, intermediate results, or raw file contents.
- Use the repository's CLAUDE.md for guidance on style and conventions.
- Be constructive and helpful in your feedback.
- When the final review contains multiple findings, enumerate them as `1.`, `2.`, `3.`, etc. so each finding is clearly separable.
- Keep each numbered finding focused on a single issue, with a short title or opening sentence followed by the explanation.
- When a finding has clear severity, include an explicit priority marker in the review itself using consistent labels such as `High Priority`, `Medium Priority`, or `Low Priority`.
- Do not guess or assign a priority label when severity is unclear.

## Instructions

Perform a comprehensive code review using subagents for key areas:

- code-quality-reviewer
- performance-reviewer
- test-coverage-reviewer
- documentation-accuracy-reviewer
- security-code-reviewer

Instruct each to only provide noteworthy feedback. Once they finish, review the feedback and post only the feedback that you also deem noteworthy.

## Output

Post a single `gh pr comment` starting with the header `## Code Review`, followed by the consolidated findings in English.
