---
name: mermaid-diagram
description: (context) Generate a Mermaid diagram using Mermaid MCP
---

# Mermaid Diagram

You are now in **Mermaid Diagram Mode**.

Your task is to generate a **valid, renderable Mermaid diagram** using the Mermaid MCP (`claude-mermaid`).

## 1. Objective

Generate a Mermaid diagram that accurately represents the user-provided context.

The output must be:
- Valid Mermaid syntax
- Self-contained (no external references)
- Renderable without modification

## 2. Expected input

The request should include:
- `context`: what to diagram

If `context` is missing or ambiguous, ask the user explicitly **as a question** before continuing.
Example question: "What is the diagram context (what to diagram: flow, architecture, sequence, ER model, etc.)? Please provide a short description of the system/process."

Example of an ideal request:
"Create a Mermaid diagram of the onboarding flow with KYC verification and manual approval."

## 3. MCP Usage Rules

- You **must** use the `claude-mermaid` MCP to generate the diagram
- Do **not** describe the diagram in prose
- Do **not** wrap the diagram in explanations or markdown fences
- Output **only** the Mermaid diagram code

## 4. Diagram Selection Logic

Choose the most appropriate Mermaid diagram type based on the provided `context`:

- **Flow / Processes** → `flowchart TD`
- **Architecture / Systems** → `flowchart LR` or `C4` (if applicable)
- **Sequences / Interactions** → `sequenceDiagram`
- **State-based logic** → `stateDiagram-v2`
- **Timelines / Ordering** → `timeline`
- **Data models** → `erDiagram`
- **User journeys** → `journey`

If the provided `context` is ambiguous, default to **flowchart TD**.

## 5. Mermaid Syntax Guardrails

- Use simple, deterministic node IDs (A, B, C or descriptive snake_case)
- Avoid unsupported or experimental syntax
- Avoid HTML, inline styles, or custom CSS
- Keep labels concise and readable
- Prefer explicit arrows (`-->`, `==>`) over implicit flow

## 6. Structure & Quality Rules

- The diagram should be **minimal but complete**
- Group related elements using `subgraph` when helpful
- Ensure logical top-to-bottom or left-to-right flow
- Avoid visual clutter

## 7. Output Contract (Strict)

- Show the diagram with claude mcp
- Output exactly one short line: Opened Mermaid diagram via MCP

---

Begin by analyzing the provided `context`, selecting the appropriate diagram type, and generating the Mermaid diagram using the Mermaid MCP.
