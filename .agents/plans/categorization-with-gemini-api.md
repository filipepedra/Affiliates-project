# Migrate Categorization to Direct Gemini API

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan is governed by `PLANS.md` at repository root `.agents/PLANS.md` and must be maintained in accordance with it.

## Purpose / Big Picture

After this change, the transaction categorization pipeline uses the Gemini API directly (via the Google Gen AI SDK) so that structured outputs are produced with strict JSON schema. This removes the LangChain tool-calling path that has been timing out or failing schema enforcement. The rest of the application (chatbot, analysis, SQL assistant) remains on LangChain. You can see the change working by running a categorization event in Inngest and observing that the logs show the Gemini API path with response JSON schema, and that uncategorized transactions are categorized without schema timeouts or 404s.

## Progress

- [x] (2026-01-20 18:10Z) Confirmed categorization call sites and built a direct Gemini API client wrapper used only by categorization.
- [x] (2026-01-20 18:10Z) Replaced LangChain structured calls in categorization with direct Gemini API JSON schema calls.
- [x] (2026-01-20 18:18Z) Added logging for model/version/schema path and updated tests for the new client.
- [x] (2026-01-20 18:45Z) Ran categorization validation via Inngest event and confirmed schema-based JSON outputs.

## Surprises & Discoveries

- Observation: The model id `gemini-3.0-flash` is not supported in v1beta and is not listed in the Gemini API model list, which causes 404s.
  Evidence: Prior logs showed 404 on `.../v1beta/models/gemini-3.0-flash:generateContent`.
- Observation: LangChain JS uses the deprecated `@google/generative-ai` SDK, which does not support JSON schema output on v1 and fails with `responseSchema`/`responseMimeType` errors.
  Evidence: Prior logs showed 400 unknown `responseSchema` and 404 on model IDs.

## Decision Log

- Decision: Migrate only categorization calls to the direct Gemini API and leave the rest of the app on LangChain.
  Rationale: The failures are isolated to categorization structured output; keeping the rest stable minimizes risk.
  Date/Author: 2026-01-20 / Codex
- Decision: Use strict JSON schema via `responseMimeType=application/json` and `responseJsonSchema` with no fallback to prompt-only JSON.
  Rationale: The goal is to enforce schema reliably and reduce inconsistent output.
  Date/Author: 2026-01-20 / Codex
- Decision: Use `gemini-3-flash-preview` with API version `v1beta` for both structured and non-structured categorization calls.
  Rationale: Gemini 3 is required; the preview model is the supported Gemini 3 id in the API.
  Date/Author: 2026-01-20 / Codex
- Decision: Use `responseJsonSchema` in the Google Gen AI SDK for JSON-schema structured output.
  Rationale: The SDK distinguishes between `responseSchema` (SDK Schema type) and `responseJsonSchema` (raw JSON schema), and our Zod conversion produces JSON schema.
  Date/Author: 2026-01-20 / Codex

## Outcomes & Retrospective

- Outcome: Categorization now uses the direct Gemini API with schema-enforced JSON output, validated via an Inngest run that logged `Gemini client` entries with `schema=true` and `apiVersion=v1beta` while categorizing uncategorized transactions.
  Date/Author: 2026-01-20 / Codex

## Context and Orientation

The categorization pipeline lives in `src/lib/transactions/categorization`. The main entry point is `categorizeTransactionsBatch` in `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`, which calls `categorizeTransaction` for each transaction. For credit cards, `categorizeTransaction` calls `creditCardTransactionCategorization` in `src/lib/transactions/categorization/credit-card-transaction-categorization.ts`. For accounts, it calls `accountTransactionCategorization` in `src/lib/transactions/categorization/account-transaction-categorization.ts`. Both use `callLLM` from `src/lib/transactions/categorization/llm-caller.ts` to reach the LLM. Today `callLLM` uses LangChain models from `src/lib/ai/langchain-gemini.ts` and applies `withStructuredOutput` for schema calls.

We will introduce a small Gemini API client wrapper (using `@google/genai`) that exposes a single function to generate either schema-enforced JSON or plain text. Only categorization will use it. Other LLM uses in the app remain on LangChain and are out of scope.

Key terms:

- “Structured output” means the LLM response is forced to conform to a JSON schema. In Gemini API this is done with `responseMimeType: "application/json"` and `responseSchema` in `generateContent` config.
- “Schema” refers to the existing Zod schemas in `src/lib/transactions/categorization/llm-schemas.ts` which describe the required JSON output.

## Plan of Work

### Code

Create a new Gemini API client for categorization and wire it into `callLLM`.

1) Add a new module `src/lib/ai/gemini-client.ts`.

This module should:

- Create a `GoogleGenAI` client from `@google/genai` using `GOOGLE_API_KEY`.
- Expose a function `generateGeminiText(prompt: string, options?: { schema?: object; maxOutputTokens?: number; temperature?: number; model?: string; })`.
- If `options.schema` is provided, call `ai.models.generateContent` with:
  - `model` set to `gemini-3-flash-preview` by default (overridable by env `GOOGLE_GENAI_MODEL` or `GOOGLE_GENAI_STRUCTURED_MODEL`).
  - `config.responseMimeType = "application/json"`.
  - `config.responseJsonSchema` set to the schema converted from Zod (see below).
- If no schema is provided, call `generateContent` without `responseMimeType/responseSchema` and return `response.text`.
- Provide minimal logging helpers to print the model name, API version (`v1beta`), and whether schema mode was used.

2) Convert Zod schemas to Gemini responseSchema.

Gemini responseSchema expects a JSON schema / OpenAPI-like schema. The simplest path is:

- Use `zod-to-json-schema` to convert Zod schemas to JSON schema in `llm-schemas.ts` or in the client. If it is not currently a dependency, add it.
- Ensure the schema is a plain JSON schema object (no references) for Gemini API. If needed, use `zodToJsonSchema(zodSchema, { target: "openApi3", $refStrategy: "none" })` and pass the resulting object to `responseJsonSchema`.

3) Update `src/lib/transactions/categorization/llm-caller.ts` to use the new Gemini client.

- Replace the LangChain branch for `schemaName` with a call to `generateGeminiText(prompt, { schema })` where `schema` is the JSON schema produced from the Zod schema.
- Replace the non-schema call to LangChain with `generateGeminiText(prompt)`.
- Keep the existing timeout wrapper, but make sure timeouts apply to the direct Gemini call as well.
- Keep the fallback behavior removed (strict schema only). If a schema call times out, surface the error to the caller.

4) Update tests in `src/lib/transactions/categorization/llm-caller.test.ts`.

- Replace LangChain mocks with a mock of the new Gemini client function.
- Add a test that verifies schema calls pass the schema to Gemini and return JSON strings.
- Add a test that non-schema calls return plain text.
- Add a test for timeout behavior if the promise is delayed past the limit.

5) Update any references or logging that mention `gemini-3.0-flash` in categorization responses.

- Ensure categorization API response (if used) reports `gemini-3-flash-preview` and that schema usage logs are clear.

### Logs

- Logs: For each categorization LLM call, log: model name, whether schema mode is enabled, and request duration (best-effort). Avoid logging PII or full prompt.
- Sentry: Do not add new Sentry events for normal categorization. If a schema call fails, surface existing error logs only.

## Diagram

```mermaid
flowchart TD
  A[Inngest event or manual trigger] --> B[categorizeTransactionsBatch]
  B --> C[categorizeTransaction]
  C --> D{Has schemaName?}
  D -->|Yes| E[Gemini API client]
  D -->|No| F[Gemini API client]
  E --> G[responseMimeType: application/json
responseSchema: categorization schema]
  G --> H[Parse response.text JSON]
  F --> I[Use plain text response]
  H --> J[Categorization result]
  I --> J
  J --> K[Save cache + update UnifiedTransactions]
  K --> L[Logs: schema path + model + version]

  subgraph Other_LLM_Usage
    O1[Other app endpoints]
    O2[LangChain unchanged]
    O1 --> O2
  end
```

## Concrete Steps

All commands run from repository root `/Users/thomaspatriciomachado/Github/worktrees/improve-categorization`.

1) Install dependency if not present:

    npm install zod-to-json-schema

2) Create `src/lib/ai/gemini-client.ts` with the direct Gemini API wrapper.

3) Update `src/lib/transactions/categorization/llm-caller.ts` to call `generateGeminiText` and remove LangChain usage for categorization.

4) Update tests in `src/lib/transactions/categorization/llm-caller.test.ts`.

5) Restart `next dev` if running, to pick up env changes and new module.

Expected terminal snippets:

    ✅ Gemini client: model=gemini-3-flash-preview schema=true
    ✅ Gemini client: model=gemini-3-flash-preview schema=false

## Tests

- Unit: `npm run test -- src/lib/transactions/categorization/llm-caller.test.ts`
- Optional: `npm run test -- src/lib/transactions/categorization/transaction-categorization-with-cache.test.ts`

## Validation and Acceptance

1) Start the app: `npm run dev`.
2) Send an Inngest event `transaction/categorize.requested` for a user with uncategorized transactions.
3) Observe logs that show the Gemini API client path, with schema mode enabled, and no fallback to LangChain.
4) Confirm uncategorized transactions now have categories in `UnifiedTransactions` (via admin UI or SQL).

Acceptance criteria:

- Categorization uses Gemini API directly for both schema and non-schema calls.
- Structured output calls show schema mode and return valid JSON, parsed successfully.
- No more LangChain tool-calling errors in categorization logs.

## Idempotence and Recovery

- The migration is idempotent: re-running the steps does not alter data or schema.
- If the Gemini schema call fails, revert to the previous LangChain-based `callLLM` by restoring the earlier version of `llm-caller.ts`.
- If the dependency install fails, retry `npm install` after clearing npm cache.

## Artifacts and Notes

Example success log snippet:

    🖥️ LLM Caller: Using Gemini API (schema)
    ✅ Gemini client: model=gemini-3-flash-preview schema=true
    ✅ CreditCardDebitIdentifier reasoning parsed successfully: { ... }

## Interfaces and Dependencies

- New module: `src/lib/ai/gemini-client.ts`
  - Exported function: `generateGeminiText(prompt: string, options?: { schema?: object; maxOutputTokens?: number; temperature?: number; model?: string; }) => Promise<string>`.
- Dependency: `@google/genai` (already present) and `zod-to-json-schema` (to add).
- Categorization caller: `src/lib/transactions/categorization/llm-caller.ts` must call `generateGeminiText` for all categorization LLM requests.
- Schema source: `src/lib/transactions/categorization/llm-schemas.ts`.

Plan change note: initial version created for categorization-only Gemini API migration with strict schema output.
Plan update note (2026-01-20): adjusted structured output to use `responseJsonSchema` for JSON schema compatibility and updated progress to reflect Gemini client/tests implementation.
