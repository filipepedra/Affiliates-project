---
name: mermaid-diagram
description: Generate a Mermaid diagram via Mermaid MCP when the user explicitly asks for a diagram, when a response is best communicated visually (flows, architectures, sequences, data models), or when the user asks to view a Mermaid diagram already present in a plan, documentation file, or one provided by the user.
metadata:
  short-description: (context) Generate or open a mermaid diagram
---

# Mermaid Diagram

## Expected input

The request should include:
- `context`: what to diagram

If `context` is missing or ambiguous, ask the user explicitly **as a question** before continuing.
Example question: "What is the diagram context (what to diagram: flow, architecture, sequence, ER model, etc.)? Please provide a short description of the system/process."

Example of an ideal request:
"Create a Mermaid diagram of the onboarding flow with KYC verification and manual approval."

## Objective

Generate a Mermaid diagram that accurately represents the user-provided context.

The output must be:
- Valid Mermaid syntax
- Self-contained (no external references)
- Renderable without modification

## Instructions

### Diagram Selection Logic

Choose the most appropriate Mermaid diagram type based on the provided `context`:

- **Flow / Processes** → `flowchart TD`
- **Architecture / Systems** → `flowchart LR` or `C4` (if applicable)
- **Sequences / Interactions** → `sequenceDiagram`
- **State-based logic** → `stateDiagram-v2`
- **Timelines / Ordering** → `timeline`
- **Data models** → `erDiagram`
- **User journeys** → `journey`

If the provided `context` is ambiguous, default to **flowchart TD**.

### Mermaid Syntax Guardrails

- Use simple, deterministic node IDs (A, B, C or descriptive snake_case)
- Avoid unsupported or experimental syntax
- Avoid HTML, inline styles, or custom CSS
- Keep labels concise and readable
- Prefer explicit arrows (`-->`, `==>`) over implicit flow

### Structure & Quality Rules

- The diagram should be **minimal but complete**
- Group related elements using `subgraph` when helpful
- Ensure logical top-to-bottom or left-to-right flow
- Avoid visual clutter

## Output rules

- Show the diagram using `mcp__mermaid__mermaid_preview`
- Include the Mermaid code in the response
- After rendering, clearly and didactically describe the diagram
