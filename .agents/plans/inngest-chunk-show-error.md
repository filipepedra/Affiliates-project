# Make Inngest chunk jobs fail on LLM errors

This plan is a living document. The sections `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` must be kept up to date as work proceeds.

This plan follows `/Users/thomaspatriciomachado/Github/teller/.agents/PLANS.md` and must be maintained in accordance with it.

## Purpose / Big Picture

After this change, categorization chunk jobs in Inngest will only show as successful when LLM calls complete without errors. If the LLM fails, the chunk job will throw, Inngest will retry the same chunk according to its existing retry policy, and the job will be marked failed only after retries are exhausted. This makes the Inngest dashboard reflect the real completion state of chunk categorization. You can see it working by triggering a chunk with an LLM error (for example, rate limit) and observing the job attempt fail and then retry until it either succeeds or is marked failed.

## Progress

- [x] (2026-01-21 00:00Z) Review current categorization flow and error handling for LLM failures in chunk jobs.
- [x] Update the chunk categorization path so LLM errors are surfaced as thrown errors during Inngest execution.
- [x] Add or adjust tests to confirm LLM error propagation causes job failure and retry behavior remains unchanged.
- [x] Validate the behavior with a local run or test output and capture evidence.

## Surprises & Discoveries

- Observation: 
pm run test fails locally due to missing Prisma client generation and missing Open Finance env config in unrelated suites.
  Evidence: Jest errors from @prisma/client initialization and missing env vars (ONBOARD_API_URL) on 2026-02-03.

## Decision Log

- Decision: Fail the Inngest chunk job on any LLM error so retries remain managed by Inngest and the job only shows failed after retries are exhausted.
  Rationale: This matches the desired operational behavior and keeps retry policy unchanged.
  Date/Author: 2026-01-21 / Codex

## Outcomes & Retrospective

- (2026-02-03) Implemented throw-on-LLM-error for Inngest chunk path; full test suite passed after prisma generate.

## Context and Orientation

The Inngest chunk worker is implemented in `src/inngest/functions/categorize-transactions.ts` as `categorizeUncategorizedTransactions`. It calls `categorizeChunkBody`, which invokes `categorizeTransactionsBatch` from `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`. That function uses `categorizeTransaction`, which calls either `creditCardTransactionCategorization` or `accountTransactionCategorization`. Those functions ultimately call `callLLM` in `src/lib/transactions/categorization/llm-caller.ts`. Today, LLM failures are logged and converted into “no category” results instead of throwing, so Inngest considers the chunk job successful. This plan changes the behavior only for the Inngest chunk execution path so that LLM errors cause the chunk job to throw and be retried by Inngest.

Define “LLM error” for this plan as any exception thrown by `callLLM` or any downstream parsing/validation that results in a thrown error. “Chunk job” refers to the Inngest function `categorizeUncategorizedTransactions` that handles the `transaction/categorize.chunk` event.

## Plan of Work

### Code

We will adjust the categorization path used by Inngest to propagate LLM errors upward instead of returning a `null` category. The implementation will keep retries exactly as configured in the Inngest function; the only change is that an LLM error will throw so Inngest can mark the attempt failed and retry.

1. Identify where LLM errors are swallowed. In `src/lib/transactions/categorization/credit-card-transaction-categorization.ts` and `src/lib/transactions/categorization/account-transaction-categorization.ts`, errors are caught and returned as `status: "error"`. In `src/lib/transactions/categorization/transaction-categorization-with-cache.ts`, a `status: "error"` results in `null` category without throwing. We will introduce a way for the Inngest chunk path to treat `status: "error"` as a thrown error.

2. Add a new option to `categorizeTransactionsBatch` (for example `failOnError` or `throwOnLLMError`) and wire it from the Inngest chunk worker. When this option is enabled, if a call to `categorizeTransaction` returns an LLM error (or throws), we will propagate an error so the chunk worker throws. The “normal” paths used by scripts or admin pages should continue to work as they do today, unless explicitly enabled.

3. Update the chunk worker in `src/inngest/functions/categorize-transactions.ts` so it passes the new option when running in Inngest. This change ensures any LLM error results in the chunk attempt throwing.

4. Ensure error logs remain in English and are meaningful for production troubleshooting. The job should still emit the existing logs; the new behavior should add a clear error message that indicates the LLM failure caused the chunk to abort.

### Logs

- Sentry: Capture the error that caused the chunk to fail, including context that it occurred during Inngest chunk processing.
- Logs: Keep the current LLM error logs, but add one explicit log line in the Inngest chunk path indicating the chunk is failing due to an LLM error.

## Diagram

```mermaid
flowchart TD
  A[Inngest chunk job starts] --> B[categorizeTransactionsBatch]
  B --> C[call LLM]
  C -->|OK response| D[category computed]
  C -->|LLM error| E[Throw error from chunk]
  E --> F[Inngest marks attempt failed]
  F --> G[Inngest retries same chunk]
  G -->|Retry succeeds| H[Job completes successfully]
  G -->|Retries exhausted| I[Job marked failed]
```

## Concrete Steps

All commands should be run from `/Users/thomaspatriciomachado/Github/teller` unless stated otherwise.

1. Review relevant files to understand current error handling paths.

   Example commands:
     rg -n "categorizeTransactionsBatch|callLLM|status: \"error\"" src/lib/transactions/categorization
     rg -n "categorizeUncategorizedTransactions" src/inngest/functions/categorize-transactions.ts

   Expected outcome: you can identify where LLM errors are converted into non-throwing outcomes.

2. Implement the new option to force LLM errors to throw in `src/lib/transactions/categorization/transaction-categorization-with-cache.ts` and wire it through the Inngest chunk worker.

3. Add or update tests. The goal is to validate that when the LLM throws, `categorizeTransactionsBatch` with the new option enabled throws, and the Inngest chunk path propagates the error.

4. Run tests and capture outputs.

## Tests

- Update or add a unit test in `src/lib/transactions/categorization/transaction-categorization-with-cache.test.ts` to assert that enabling the new option causes the function to throw on LLM error.
- If there is an existing Inngest-related test that can be extended, add a focused test to ensure the chunk worker propagates the error. Otherwise, keep it to the categorization batch test.
- Run `npm run test` and expect all tests to pass.

## Validation and Acceptance

- Trigger or simulate a categorization run that forces the LLM to throw. The chunk job should fail (Inngest attempt error), then retry. If the error persists past the retry limit, the job should be marked failed.
- If the LLM succeeds on a retry, the job should complete successfully.
- The behavior should be visible either in test output or in the Inngest dashboard logs from a local run.

## Idempotence and Recovery

The changes are additive and safe to re-run. If a test fails, revert only the affected changes and reapply with the same steps. There are no data migrations or destructive operations.

## Artifacts and Notes

Include brief evidence of the error propagation behavior, such as a test failure before the change and a passing test after the change, or a short log snippet showing an Inngest attempt failing and retrying.

## Interfaces and Dependencies

- `categorizeTransactionsBatch` in `src/lib/transactions/categorization/transaction-categorization-with-cache.ts` must accept a new option that forces LLM errors to throw, and its signature must remain backward compatible for existing callers.
- `categorizeUncategorizedTransactions` in `src/inngest/functions/categorize-transactions.ts` must pass the new option so that the Inngest chunk path treats LLM errors as fatal for the attempt.

Note: This plan file was created after confirming the diagram and scope with the user. If any changes are made, update the Decision Log and add a note describing what changed and why.




