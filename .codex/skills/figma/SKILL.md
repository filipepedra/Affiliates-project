---
name: figma
description: Implement UI from Figma designs in code. Use when the task asks to build screens or components based on Figma files, translating layout, typography, spacing, colors, variants, and motion into the project’s frontend.
metadata:
    short-description: (FILE_URL) Figma MCP
---

# Figma

## Expected input
- <FILE_URL>: Figma file or specific frame URL.

## Instructions
1. If <FILE_URL> is missing, ask the user for it before continuing.
2. Use Figma MCP to inspect the target frame(s) and extract layout, spacing, typography, colors, and component variants.
3. Follow `AGENTS.md` → “Generating frontend code”.
4. **If you need to create new components, warn the user first and explain exactly which components you will add, their purpose, props/variants, and how they map to the Figma design. Only proceed after alignment.**
5. You may add **Framer Motion** animations when it improves the experience; keep them subtle, align with the design intent, and call out any assumptions.
6. Match responsive behavior from Figma (constraints/breakpoints); if unclear, state assumptions.

## Output Rules
Return a concise summary of:
  - Figma file/frame used and elements implemented.
  - tokens/components mapped.
  - new components created and their purpose/props/variants.
  - motion/animation details applied.
  - assumptions or deviations from design (if any).
