# Repository Guidelines

## Project Structure & Module Organization
- `src/app` houses the Next.js route tree, server components, and layout files; keep any new pages or API helpers under the appropriate segment.
- `src/components`, `src/hooks`, `src/contexts`, `src/lib`, and `src/open-finance` contain reusable UI, state management, utility helpers, and the Open Finance integrations respectively; mirror those folders when adding related logic.
- `src/ingest`, `src/instrumentation.ts`, and `middleware.ts` coordinate background jobs, instrumentation, and request guards; keep long-running utilities in `scripts/` so they can be invoked with `tsx` commands.
- Assets like Prisma schemas live under `prisma/`, while living documentation stays in `docs/` (see `docs/categorization/` and `docs/open-finance/`).

## Build, Test, and Development Commands
- `npm install` to bootstrap dependencies and `npm run dev` to launch `next dev` on `localhost:3000`.
- `npm run build` / `npm start` for production builds and served releases.
- `npm run lint` and `npm run lint:fix` rely on Next.js’ bundled ESLint rules plus `eslint-config-prettier`; run before commits.
- `npm run format` / `npm run format:check` use Prettier 3 to keep spacing and imports consistent.
- `npm run test` invokes Jest with `ts-jest`—run it after touching shared logic.
- Prisma helpers (`npm run db:generate`, `db:push`, `db:reset`, `db:studio`, `db:deploy`) and data scripts (`npm run db:dump-restore-local`, `sync:user`, `logdev`, etc.) belong to `scripts/`; run them with their descriptive names when updating the database layer.

## Coding Style & Naming Conventions
- TypeScript + Next.js conventions prevail: `PascalCase` for components and hook wrappers, `camelCase` for functions, and `snake_case` only in database column definitions.
- Keep routes in `src/app` folder-based and use `page.tsx`, `route.ts`, or `layout.tsx` to match Next’s convention.
- Tailwind + Shadcn/Radix components should rely on `clsx`/`cva` for conditional classes; keep styling logic near the component file.
- Run `npm run lint`/`npm run format` after edits so the shared ESLint + Prettier toolchain enforces consistent spacing, semicolons, and import ordering.

## Testing Guidelines
- Tests live alongside the code they cover (`__tests__` folders or `*.test.ts[x]`) and target business rules (e.g., categorization helpers) via Jest.
- Use the existing `jest.config.js` mapping (`^@/(.*)$` → `src/$1`) so imports remain rooted at `@/`.
- Keep each spec focused, give descriptive names (`credit-card-transaction-categorization.test.ts`), and rerun `npm run test` before merging.

## Commit & Pull Request Guidelines
- Never run commits without explicit permission from the user in the current session. Always confirm with the user before executing `git commit`, even if the command was approved earlier.
- Commits follow short action phrases—past history shows verbs like `sync`, `add`, `update`, `remove` (e.g., `sync user data script`). Match that tone and keep the subject line to ~50 chars.
- Pull requests should include a clear summary, linked issue or Jira reference when applicable, and a short testing list (commands run locally).
- Attach screenshots or recordings only when UI changes require validation; mention backend migrations or script runs in the description so reviewers can reproduce.

## Using MCPs
- When using Neon MCP, the project/branch to be referenced is `teller-open-banking/main`. Use this identifier for connections, commands, and environment descriptions related to Neon operations.

## ExecPlans
- When writing complex features or significant refactors, use an ExecPlan (as described in `.agents/PLANS.md`) from design to implementation.  
- Each ExecPlan must be saved as a new file in `.agents/execplans/$FEATURE-plan.md` (for example, `payments-refactor-plan.md`), ensuring future agents can easily locate and follow all plans.

## Generating frontend code
- Never edit the root component in /component folder, quando precisar alterar um componente altere na instância dele na tela. Só edite o componente raiz caso o desenvolvedor pedir
- Always use shadcn/UI components, só use componentes de outras bibliotecas caso o desenvolvedor pedir
- Sempre use as classes do tailwind para criar os estilos no HTML
- Respeite o os design tokens colocados na raiz do shadcn

# Documentation
## How to document
- Documentation entrypoint: `docs/README.md`.
- Keep new architecture notes in `docs/` under the appropriate subfolder
- Update `docs/README.md` when introducing new subsystems.
- Update this file (`AGENTS.md`) when creating new documentation.

## Documentation map
```
docs/
├── README.md                                  # Documentation entrypoint (index + how to navigate)
├── categorization/
│   ├── categorization-architecture.md         # Categorization architecture (modules, LLM caller, data flow)
│   └── mcc-categorization.md                  # MCC categorization system (scripts, UI review, APIs, usage)
└── open-finance/
    ├── open-finance-transactions.md           # Transaction endpoints, date windows, quotas, and internal usage
    ├── open-finance-tokens.md                 # Token model (system vs consent), flows, and where it lives in code
    └── dcr-dcm-notes.md                       # DCR/DCM concepts, Celcoin flow, and ERRO_FLUXO_DCM handling notes
```

- `docs/README.md`: start here; canonical index and “what lives where”.
- `docs/categorization/categorization-architecture.md`: how the categorization system is structured (client/server boundaries, modules, and data flow).
- `docs/categorization/mcc-categorization.md`: how MCC codes are categorized (batch script, admin review UI, API endpoints, and usage helpers).
- `docs/open-finance/open-finance-transactions.md`: Open Finance transaction endpoints we call, allowed date windows, monthly limits, and how cron vs `sync:user` should use them.
- `docs/open-finance/open-finance-tokens.md`: which token to use when (system vs consent), everyday flows, caching/refresh behavior, and code entry points.
- `docs/open-finance/dcr-dcm-notes.md`: operational notes on DCR/DCM, how Celcoin revalidates clients, and what `ERRO_FLUXO_DCM` means for recovery.
