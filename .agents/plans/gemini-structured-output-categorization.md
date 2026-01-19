# Switch categorization to Gemini 3.0 Flash with structured JSON output

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan follows the requirements in `/.agents/PLANS.md` from the repository root and must be maintained in accordance with it.

## Purpose / Big Picture

After this change, the transaction categorization pipeline will use the Gemini 3.0 Flash model through LangChain and will request structured JSON output directly from Gemini so the system receives valid JSON more reliably without prompt-based retries. Users can observe the improvement by running a categorization flow and seeing JSON parsing succeed without the previous retry prompt, while other LLM features (chatbot, assistant, SQL) continue to work with the same free-form responses.

## Progress

- [x] (2026-01-19 23:35Z) Locate current LangChain Gemini configuration and all categorization entry points that parse JSON.
- [x] (2026-01-19 23:35Z) Decide and document the structured output approach in LangChain (schema-based response formatting) and how it integrates with the existing prompts.
- [x] (2026-01-19 23:50Z) Update the LangChain Gemini configuration to Gemini 3.0 Flash and enable structured output for categorization only.
- [x] (2026-01-19 23:50Z) Remove the prompt-based JSON retry in categorization while keeping existing error/undefined behavior.
- [x] (2026-01-19 23:55Z) Add/adjust tests for JSON parsing and LLM caller behavior in categorization.
- [ ] Validate with targeted tests and a manual run that structured output returns valid JSON (completed: lint, tsc, llm-json, llm-caller; remaining: manual categorization run).
- [ ] Update plan living sections with final outcomes and any discoveries.

## Surprises & Discoveries

- Observation: None yet.
  Evidence: N/A

## Decision Log

- Decision: Scope includes all transaction categorization calls plus other LLM endpoints for model swap, but structured JSON enforcement only applies to categorization.
  Rationale: User requested Gemini 3.0 Flash everywhere, but JSON enforcement is only relevant to categorization prompts that parse JSON.
  Date/Author: 2026-01-19 / Codex

- Decision: Remove the prompt-based JSON retry after introducing structured output.
  Rationale: User explicitly requested removing the retry prompt and relying on structured output for JSON validity.
  Date/Author: 2026-01-19 / Codex

## Outcomes & Retrospective

- Not completed yet.

## Context and Orientation

The categorization pipeline lives under `src/lib/transactions/categorization/`. It builds prompts that demand JSON output, calls the LLM through `src/lib/transactions/categorization/llm-caller.ts`, and parses results with `src/lib/transactions/categorization/llm-json.ts`. The LLM caller uses LangChain on the server by importing `src/lib/ai/langchain-gemini.ts`. Client-side calls go through the API route `src/app/api/categorize-transaction/route.ts` which also uses the same LangChain model. Other LLM-related endpoints include `src/app/api/chatbot/route.ts`, `src/app/api/assistant/generate-analysis/route.ts`, and `src/lib/ai/sql-database-chain.ts`; these do not require JSON parsing, but should switch to the same Gemini 3.0 Flash model per scope.

“Structured output” here means configuring the Gemini model to return JSON that conforms to a declared schema instead of relying on prompt instructions alone. This reduces parse errors and makes responses more reliable.

## Plan of Work

### Code

First, inspect `src/lib/ai/langchain-gemini.ts` to find how the Gemini model is currently initialized and where the model name is set. Update the model to `gemini-3.0-flash`. If the repository has separate “creative” or “analysis” models, update each to the new model unless there is a strong reason (documented in code comments) to keep a different model for non-categorization routes.

Next, identify all categorization entry points that parse JSON, which include files like `src/lib/transactions/categorization/credit-card-transaction-categorization.ts` and `src/lib/transactions/categorization/account-transaction-categorization.ts`. These should continue to call `callLLM`, but their prompts should be paired with structured output enforcement at the LLM layer. Implement structured output in the LangChain Gemini configuration by providing a schema and setting JSON output mode for the categorization calls only. The recommended approach is to extend the LLM caller so it can accept a “response schema” parameter and configure the LangChain Gemini invocation to enforce JSON output when a schema is supplied. Ensure the schema aligns with the existing TypeScript types used by the categorization results, without changing the fields or names.

Then, remove the prompt-based JSON retry behavior. In `src/lib/transactions/categorization/credit-card-transaction-categorization.ts` and any other categorization modules with a JSON retry, remove the second prompt and retry call, while keeping the same return behavior when parsing fails (for example, return `undefined` or throw errors exactly as the current code does). Preserve the logging and error messages, since they are useful for debugging.

Finally, ensure the `/api/categorize-transaction` endpoint continues to work with the updated model configuration. It should either use the same `callLLM` path or a new helper that can pass a schema for categorization if needed. Avoid changing other API routes unless necessary for the model swap.

### Logs

- Sentry: Capture unexpected errors from JSON parsing failures in categorization without including transaction PII.
- Logs: Keep existing console logs for invalid JSON responses; update only if they reference removed retry paths.

## Diagram

flowchart TD
  A[Categorization call] --> B[Build prompt plus JSON schema]
  B --> C{callLLM context}
  C -->|Client| D[/api/categorize-transaction/]
  C -->|Server| E[langchainModel invoke]
  D --> E
  E --> F[Gemini 3.0 Flash structured output]
  F --> G[JSON response]
  G --> H[parseJsonResponse and schema validation]
  H -->|valid| I[Use result]
  H -->|invalid| J[Keep existing behavior and log]

  K[Other LLM endpoints] --> L[langchainModel invoke]
  L --> M[Gemini 3.0 Flash freeform]
  M --> N[Text response]

## Concrete Steps

Work in `/Users/thomaspatriciomachado/Github/worktrees/improve-categorization`.

1) Locate the Gemini LangChain configuration and note the model name(s).

   Example command:
     rg -n "langchain-gemini|ChatGoogleGenerativeAI|gemini" src/lib/ai

2) Update the model name(s) in `src/lib/ai/langchain-gemini.ts` to `gemini-3.0-flash`.

3) Add structured output support to the LLM caller and categorization flows.

   - Introduce a way for `callLLM` to accept an optional schema object.
   - Configure the LangChain Gemini invocation to return JSON when schema is present.
   - Ensure the schema matches existing categorization response shapes.

4) Remove JSON retry prompt logic from categorization modules.

5) Run lint and type-check to catch regressions.

   Example commands:
     npm run lint
     npx tsc --noEmit

6) Run or update tests related to categorization JSON parsing.

   Example commands:
     npm run test -- llm-json
     npm run test -- llm-caller

7) Validate manually by invoking a categorization flow or API endpoint and confirm JSON parsing succeeds without retry logs.

## Tests

Add or adjust unit tests under `src/lib/transactions/categorization/__tests__/` for:

- JSON parsing behavior when responses are valid JSON and when they are invalid.
- LLM caller behavior when structured output is enabled and when it is not.

Run:

- `npm run test -- llm-json`
- `npm run test -- llm-caller`
- `npx tsc --noEmit`

## Validation and Acceptance

- When running a categorization flow (via script or API), observe a successful categorization with no retry prompt logs and a valid parsed JSON object.
- For a deliberately malformed response in tests, verify that the function behaves exactly as before (returns `undefined` or throws an error depending on the function) and logs the parsing failure.
- Run `npm run test` for the affected tests and expect them to pass; any new test added should fail before the change and pass after.

## Idempotence and Recovery

The changes are safe to reapply; they only modify model configuration and prompt handling. If structured output causes issues, revert by removing schema enforcement in `callLLM` and restoring the previous retry prompt logic in categorization. Keep logs intact for troubleshooting.

## Artifacts and Notes

Example of expected log behavior after changes (no retry prompt in categorization):

  ❌ Error parsing CreditCardDebitIdentifier JSON
  Response that failed to parse: <raw response>

## Interfaces and Dependencies

Use the existing LangChain Gemini integration from `@langchain/google-genai`. Ensure the model configuration supports structured output for JSON schema and is applied only for categorization calls. The main interfaces to touch are:

- `src/lib/ai/langchain-gemini.ts` for model initialization
- `src/lib/transactions/categorization/llm-caller.ts` for passing structured output schema
- `src/lib/transactions/categorization/*.ts` for removing retry prompt logic and passing schema

At the end of the work, the categorization functions should still accept and return the same types, and other endpoints should still return free-form text.

Note: If the LangChain Gemini client in this repo does not support structured output directly, add a thin adapter in `src/lib/ai/` that uses the provider’s JSON output mode for Gemini and wire it into `callLLM` for categorization only.

Plan update note (2026-01-19): Marked implementation and test steps completed after adding schema-based structured output, removing retry prompts, updating model versions, and running lint/tsc/unit tests. Manual validation is still pending.
