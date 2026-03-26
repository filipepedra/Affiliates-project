---
name: epic
description: Plan and orchestrate an epic as a parent issue with child issues, explicit dependency mapping, and Mermaid blocker diagram. Use when the user asks to break a project into GitHub issues, define which issue blocks another, and centralize everything in one parent issue body. Always invoke the existing $issue skill to create, edit, and fetch GitHub issues.
---

# Epic

## Objective

Build a complete issue plan around one parent epic. Keep project context in the parent issue body, map child issues and blockers, and keep the parent synchronized with final issue links and dependency graph.

## Required Delegation

- Always invoke `$issue` for any GitHub issue operation (create, edit, fetch, labels, milestone, project fields).
- Always invoke `$mermaid-diagram` to present the draft dependency diagram to the user in rendered form before asking for confirmation.
- After creating/updating issues, invoke `$cmux-browser` to open the parent issue URL when available (unless the user explicitly asks not to open browser surfaces).
- Do not reimplement issue creation/edit logic in this skill.
- Treat this skill as planner and orchestrator; treat `$issue` as issue execution layer.
- Treat `$mermaid-diagram` as the diagram rendering/validation layer.
- Always write all issue content in English (parent issue and child issues): title, body, acceptance criteria, dependency notes, and checklist text.

## Workflow

1. Capture project context

- Summarize problem, objective, in-scope, out-of-scope, assumptions, risks, and acceptance criteria.
- Keep context concise and actionable.

2. Propose issue breakdown

- Create a child issue list with clear deliverables.
- Keep each issue independently testable and reviewable.
- Assign a dependency direction for each issue (`blocks` or `blocked by`).
- Assign a stable plan index to each child issue (`1.`, `2.`, `3.`, ...). Reuse this same index in the Mermaid node labels.

3. Build dependency diagram

- Generate a Mermaid `graph TD` showing child issue dependencies.
- Keep arrows aligned with execution order: `A --> B` means A blocks B.
- Show only real dependencies between child issues (example: `#358 --> #359`).
- Prefix every child node label with its plan index from the draft explanation, so boxes and text stay aligned (example: `2. Authenticated category override API`).
- Never draw dependency arrows from the parent epic node to child issues.
- If the parent epic appears in the diagram, keep it as a visual label/grouping element only, without dependency edges.
- Always style the parent epic node with a distinct fill color from child task nodes.
- Keep the parent epic node visually above child tasks. If needed, use Mermaid invisible layout links (`~~~`) only for positioning, never as dependency semantics.

4. Present a draft and ask for confirmation (mandatory gate)

- Before any GitHub write operation, present:
  - Parent epic draft title and short description.
  - Full list of proposed child issues, each with a short description.
  - Dependency diagram presented via `$mermaid-diagram` (rendered explanation, not raw Mermaid source).
- Invoke `$mermaid-diagram` with the draft dependency logic and include its rendered explanation in the confirmation message.
- If `$mermaid-diagram` cannot render cleanly, iterate on the draft diagram first and only ask for confirmation after a successful render (or after reporting a concrete blocker).
- Ask explicitly whether the user accepts the plan.
- Do not create or edit any GitHub issue until the user confirms.

5. Create parent issue through `$issue`

- Use `$issue` to create the parent epic issue.
- Include full project context and placeholders for child links.
- Ensure parent title starts with `Epic:` for scanability.

6. Create child issues through `$issue`

- Use `$issue` once per child issue.
- Keep title, body, and acceptance criteria aligned with the plan.

7. Update parent issue through `$issue`

- Replace placeholders with final child links (`#123`, `#124`, etc.).
- Add dependency section with concise blocker statements.
- Insert Mermaid diagram with real issue numbers when available, while preserving the original plan index prefix in each child box label (example: `2. #456 Authenticated category override API`).

8. Return final created issues summary

- At the end, list all created issues (parent + children) with:
  - issue number and title
  - a short description (1-2 lines)
- Keep this summary concise and easy to scan.
- End the final summary with a dedicated line containing the parent issue URL (example: `Epic issue: https://github.com/<org>/<repo>/issues/<n>`).

9. Open parent issue in browser surface

- After printing the final summary, open the parent issue URL via `$cmux-browser`.
- If browser automation is unavailable or fails, report that explicitly and still return the same `Epic issue:` URL line as fallback.

## Parent Issue Template

Use this structure in the parent body:

1. `## Project Context`
2. `## Objective`
3. `## Scope`
4. `## Epic Acceptance Criteria`
5. `## Child Issues`
6. `## Dependencies`
7. `## Diagram (Mermaid)`

Use this Mermaid pattern:

```mermaid
graph TD
  E["Epic: <title>"]
  I1["1. #<n> <issue 1>"]
  I2["2. #<n> <issue 2>"]
  I3["3. #<n> <issue 3>"]

  %% layout-only anchors to keep Epic on top (not dependency semantics)
  E ~~~ I1
  E ~~~ I2

  I1 --> I3

  classDef epic fill:#fde68a,stroke:#92400e,stroke-width:2px,color:#451a03;
  classDef task fill:#e0e7ff,stroke:#6366f1,stroke-width:1.5px,color:#1f2937;
  class E epic;
  class I1,I2,I3 task;
```

## Dependency Rules

- Avoid cycles.
- Avoid hidden dependencies.
- Prefer fewer dependencies when two options are equivalent.
- Mark critical path explicitly.

## Output Checklist

- Draft shown before creation: issue list + short descriptions + dependency diagram presented via `$mermaid-diagram`.
- Child issue numbering is explicit in the draft explanation and matches Mermaid child box labels one-to-one.
- `$mermaid-diagram` executed on the draft and its rendered explanation shown to the user before confirmation.
- Explicit user confirmation collected before creating/editing GitHub issues.
- Parent epic created via `$issue`.
- All child issues created via `$issue`.
- Parent updated with final issue links.
- Parent includes Mermaid dependency diagram.
- Parent body contains full context and acceptance criteria.
- Final response includes a concise list of all created issues with short descriptions.
- Final response ends with a dedicated `Epic issue:` line containing the parent issue URL.
- Parent issue URL is opened via `$cmux-browser` when available, with explicit fallback reporting if browser open fails.

## Response Style

- You may explain actions to the user in Portuguese when user input is in Portuguese.
- Keep reasoning concise and operational.
- If required project context is missing, infer reasonable defaults and state assumptions before creating issues.
- Never write issue content in Portuguese. Keep issue content strictly in English.
