---
name: frontend-code
description: Implement and adjust frontend code in this repository following project UI conventions. Use when working on pages, components, or interface flows.
---

## Frontend code

- Do not edit shared "base/root" components in `src/components`. If a UI change is needed, update the **instance** of the component on the specific page/screen. Only modify the base component if the developer explicitly asks.
- Use existing project components by default. The list lives in `src/components` and `docs/frontend/components.md`.
- If there is no suitable project component, use **shadcn/ui** components. Only use components from other libraries if the developer explicitly asks.
- When creating a new component, add its description to `docs/frontend/components.md` following the existing format.
- Style using **Tailwind classes** directly in JSX/TSX (avoid ad-hoc CSS outside the project's conventions).
- Add PostHog events for meaningful user actions; use centralized event/property names and include necessary properties.
- Respect Tailwind's **design tokens** (CSS variables, color/spacing scales) and keep the UI consistent with the theme.
- For frontend animations, use `framer-motion` library to maintain consistency.
- If Figma links were provided, use $figma to check each detail and implement it as closely as possible.
- Any UI implementation must be validated using `$agent-browser`. Check basic responsiveness and the main flow.
