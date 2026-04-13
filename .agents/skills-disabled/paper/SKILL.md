---
name: paper
description: Short alias for Paper MCP operations. Use when the user asks to implement existing Paper layouts in code, create new canvas layouts, adjust styles/text, duplicate nodes, or inspect structure.
---

# Paper

## Objective

Instruct how to use Paper MCP.

## Guidelines

1. Confirm the requested visual objective.
2. If Paper MCP is not connected/running, inform the user and abort.
3. Inspect the existing structure before editing (`get_basic_info`, `get_selection`, `get_tree_summary`, `get_node_info`).
4. Apply incremental changes and avoid broad destructive edits unless necessary.
5. Validate the result with screenshot(s) of affected node(s)/artboard(s).
6. Keep clear, semantic layer/frame names.
7. Finish with an objective summary of what changed and which nodes were touched.

## Instructions

### Implement Paper Layout in Code

#### Workflow

1. Use Paper MCP to inspect the target frame(s) and extract layout, spacing, typography, colors, and component variants.
2. Implement the layout in code with pixel-perfect fidelity to the Paper design.
3. Follow $frontend-code.
4. If you need to create new components, warn the user first and explain exactly which components you will add, their purpose, props/variants, and how they map to the Paper design. Only proceed after alignment.
5. You may add Framer Motion animations when it improves the experience; keep them subtle, align with the design intent, and call out any assumptions.
6. Match responsive behavior defined in Paper; if unclear, state assumptions.

#### Output Rules

Return a concise summary of:

- Paper file/frame used and elements implemented.
- tokens/components mapped.
- new components created and their purpose/props/variants.
- motion/animation details applied.
- assumptions or deviations from design (if any).

### Create Art in Paper Canvas

#### Workflow

1. Prefer editing/cloning existing nodes when practical.
2. Use `write_html` in small, progressive chunks.
3. When using `write_html`, do not include `<script>` tags, inline `on*` event handlers, or untrusted external resource URLs.
4. Name frames semantically and in an organized way for future navigation.

#### Output Rules

Return a concise summary of:

- frame names created or updated.
- nodes touched (created, edited, cloned, or deleted).
- assumptions or intentional deviations (if any).
