---
name: subagent-pr-review-fix
description: Execute the full `pr-review-fix` workflow in a separate thread by delegating to a single `pr_review_fixer` subagent, waiting for completion, and returning the full final report in the main thread. Use when the user wants PR review fixing isolated from the main conversation.
metadata:
  short-description: Run pr-review-fix in one pr_review_fixer subagent
---

# Subagent PR Review Fix

## Objective

Run the full PR review fix workflow in a separate subagent thread while keeping the main thread focused on orchestration and final reporting.

## Expected input

- Current branch context with an associated PR (or enough context to resolve the PR)
- Optional execution constraints from the user (for example, scope boundaries)

## Instructions

### 1) Resolve PR context

- Resolve the PR from the current branch using `gh pr list --repo <repo> --head <branch>` when possible.
- Use `gh pr view --repo <repo>` only as detached-HEAD fallback.
- If PR context cannot be resolved, return `blocked` with the concrete reason and do not spawn a subagent.

### 2) Create one execution subagent

- Spawn exactly one `pr_review_fixer` subagent for the full workflow.
- Do not split execution across multiple subagents unless the user explicitly asks for parallel handling.
- Keep orchestration in the main thread. The subagent owns execution; the main agent owns handoff, waiting, and final reporting.
- Use the role config to set model and reasoning. Do not pass `model` or `reasoning_effort` in the `spawn_agent` call unless the user explicitly asks for an override in the current run.
- Do not pass `fork_context`; build the handoff context explicitly in the message instead.

### 3) Build the handoff package

- Include the PR context and any user-provided scope boundaries.
- When the review-comment fetch step is gated on in-progress GitHub Actions checks, require the subagent to keep waiting for that scripted gate until it exits or reaches the configured timeout instead of reporting blocked early.
- Keep the handoff self-contained so the subagent does not need `fork_context`.

Use this handoff structure:

```text
You are executing a full PR review fix workflow in a separate thread.

Objective:
[short summary]

PR context:
[repo/branch/pr details]
```

### 4) Wait for execution to finish

- Wait for the subagent result when this skill is used.
- Do not duplicate execution work in the main thread while the subagent runs.
- If the subagent reports a blocker requiring user input, surface it clearly in the main thread.

### 5) Report back in the main thread

- Make it explicit that execution occurred in a separate subagent thread.
- Preserve the subagent status: `completed`, `partially completed`, or `blocked`.
- Return the full final report from the subagent in the main thread without changing structure.
- Copy the subagent's `Full final report` section verbatim.
- Do not summarize, rewrite, sanitize again, collapse items, or omit reviewer sections from that `Full final report`.

## Output Rules

- Return: (1) final status, (2) execution summary, and (3) the full final report verbatim in the exact format required by pr-review-fix
