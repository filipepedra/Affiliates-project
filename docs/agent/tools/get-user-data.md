## Overview

This document describes `get_user_data`, the first Teller Agent tool implemented in this repository. It is a deliberately narrow read-only SQL tool that lets the model answer factual questions with authenticated user data while keeping strong guardrails around scope, execution, and observability. The tool validates SQL shape, requires a user placeholder, injects the authenticated user id server-side, executes inside a short read-only transaction, and caps the result set before returning JSON-safe rows. It is the main contract between the Teller Agent and the database.

## Diagram

```mermaid
flowchart TD
  A["Agent proposes SQL"] --> B["normalizeSql()"]
  B --> C["validateSql()"]
  C --> D["injectCurrentUserPlaceholder()"]
  D --> E["buildClampedSql()"]
  E --> F["runReadOnlySql()"]
  F --> G["serialize JSON-safe rows"]
  G --> H["rows + rowCount + truncated"]
```

## Source of Truth

- Tool definition: `src/mastra/tools/get-user-data.ts`
- Unit tests: `src/mastra/tools/get-user-data.test.ts`
- Agent wiring: `src/mastra/agents/teller-agent.ts`

## Public Contract

Input:

```json
{
  "sql": "SELECT ..."
}
```

Output:

```json
{
  "rows": [],
  "rowCount": 0,
  "truncated": false
}
```

## Required Request Context

The tool expects a Mastra request context with:

- `userId`
- `clerkUserId`
- `authChannel` (optional)

If the authenticated context is missing, the tool throws a structured `missing_auth_context` failure instead of attempting any query.

## SQL Guardrails

The current guardrails are intentionally simple and explicit:

1. Strip Markdown SQL fences and trim trailing semicolons.
2. Reject empty SQL.
3. Reject multiple statements.
4. Allow only `SELECT` or `WITH ... SELECT`.
5. Reject obvious write-oriented SQL keywords such as `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `DROP`, `CREATE`, `TRUNCATE`, `GRANT`, `REVOKE`, `COMMENT`, `MERGE`, `CALL`, `COPY`, `REFRESH`, `REINDEX`, `VACUUM`, `ANALYZE`, and `DO`.
6. Require the `{{current_user_id}}` placeholder in the query text.
7. Replace the placeholder with the authenticated local user id on the server.
8. Wrap the query in an outer `LIMIT 201`, return at most 200 rows, and surface `truncated: true` when clipping happens.

## Execution Model

After validation, the tool runs through Prisma raw SQL inside a short read-only transaction. The transaction sets:

- `SET TRANSACTION READ ONLY`
- `SET LOCAL statement_timeout = 5000`

The Prisma transaction itself also uses a short timeout budget to avoid hanging requests. Result values are converted into JSON-safe shapes before returning:

- `Date` -> ISO string
- `bigint` -> string
- `Prisma.Decimal` -> number

## Financial Analysis Parity With `/analysis`

`get_user_data` does not enforce `/analysis` semantics in code. The Teller Agent prompt is responsible for generating SQL that mirrors the authenticated `/analysis` dataset whenever the user asks private financial-analysis questions such as monthly spending, income, category rankings, monthly result, or `Outros` totals.

Canonical query guidance:

- Read primarily from `"UnifiedTransactions"` and start with authenticated-user base rows scoped by `"UnifiedTransactions"."userId" = {{current_user_id}}`.
- Use `"creditDebitType" = 'DEBITO'` for expenses and `"creditDebitType" = 'CREDITO'` for income. Monthly result is income minus expenses.
- Exclude bill payments and investments with `"isBillPayment" IS NOT TRUE` and `"isInvestment" IS NOT TRUE`.
- Apply the same-holder nuance used by `/analysis`: keep `sameHolder = false`, also keep categorized rows, and only exclude rows where `sameHolder = true AND category IS NULL`.
- Use the last 6 custom monthly periods based on `User.monthStartDay`, falling back to `1` when the value is null or unavailable. Build explicit period bounds equivalent to `getCustomMonthPeriods` in `src/lib/transactions/date-utils.ts`, using São Paulo midnight (`America/Sao_Paulo`) converted to UTC. For example, with `monthStartDay = 3`, April 2026 starts at `2026-04-03T03:00:00Z`, not `2026-04-03T00:00:00Z`. Bucket rows with a semi-open window: `transactionDate >= period_start_utc AND transactionDate < next_period_start_utc`. Do not use timezone-less `DATE` bounds for `period_start` or `next_period_start`. Do not use `transactionDate <= period_end` when `period_end` is a date without a time component, because that can exclude transactions on the final day. Do not bucket custom months only with `date_trunc(transactionDate - offset)`, because that can diverge from the UI period windows. Responses must disclose the analyzed period.
- Use the same amount basis as `/analysis`: prefer `ABS(COALESCE("brazilianAmount", "amount"))`. Do not prefer `"amountAbs"` when `"brazilianAmount"` exists, and do not sum raw `"amount"` for spending/income analysis, because signs or non-BRL source amounts can diverge from the frontend totals.
- Normalize null or empty categories as `Outros`. Filters for `Outros` must include `category IS NULL`, `category = ''`, and already-normalized `Outros` values.
- Exclude registered split settlements (`SplitSettlement`) from expense analysis so settlement payments are not counted as ordinary spending.
- Account for split shares by default in every financial analysis, even when the user does not mention splits. The parity formula is `base_user_transactions - total_of_user_paid_split_transactions + user_share_of_user_paid_split_transactions + user_share_of_other_paid_split_transactions`.
- Implement split parity with two branches:
  - User-paid split transactions: when the underlying `UnifiedTransactions.userId = {{current_user_id}}`, subtract the full transaction amount from the base total and add the authenticated user's `TransactionSplitParticipant.shareAmountCents / 100.0`.
  - Third-party-paid split transactions: when the underlying `UnifiedTransactions.userId <> {{current_user_id}}` and the authenticated user is a participant, add the authenticated user's `TransactionSplitParticipant.shareAmountCents / 100.0` independently of the user-owned base transactions.
- In the third-party-paid branch, push the period and analysis filters into the `UnifiedTransactions` rows as early as possible, ideally through a CTE/subquery prefiltered by `transactionDate >= period_start_utc AND transactionDate < next_period_start_utc` before joining to `TransactionSplit` and `TransactionSplitParticipant`. Do not compute the user's full lifetime split history and apply the period filter only at the end.
- Split parity joins must require `TransactionSplit.voidedAt IS NULL`, `TransactionSplitParticipant.userId = {{current_user_id}}`, `SplitGroupMember.userId = {{current_user_id}}`, and `SplitGroupMember.status = 'ACTIVE'`.
- The underlying split-owned `UnifiedTransactions` in both branches must respect the same analysis filters as the base query: `creditDebitType`, period, category, `isBillPayment`, `isInvestment`, nuanced `sameHolder`, and `SplitSettlement` exclusion for expense analysis.
- Do not implement split parity only as a `LEFT JOIN` on the user's own base transactions; that misses third-party-paid split shares and diverges from `/analysis`.
- Do not claim `/analysis` parity when split adjustments were skipped. If the exact `/analysis` split adjustment is too complex for a single query, the Agent may simplify only when it explicitly discloses the limitation before presenting totals.

These rules are instructional only: they do not change SQL validation, database permissions, helper functions, views, or the `get_user_data` input/output contract.

## Failure Codes

Structured `GetUserDataToolError` failures currently use these codes:

- `missing_auth_context`
- `invalid_sql`
- `rejected_non_read_query`
- `timeout`
- `execution_failure`

These codes are useful because the agent can retry once with a simpler query after a tool/query failure, while logs and telemetry still preserve the reason category.

Mastra validation-error envelopes are rethrown after execution so failed calls persist as error states instead of successful outputs containing validation details. The rethrow keeps only safe code/message metadata in the error cause; raw SQL, input payloads, and result details stay out of Sentry/PostHog causes.

## Observability and Privacy

The tool writes internal logs for query rejection, completion, and failure using privacy-safe fields only. Logged metadata includes:

- rejection/failure code
- execution duration
- timeout flag
- truncation flag
- inferred referenced tables
- hashed user reference

The logs intentionally avoid raw SQL text, raw financial payloads, or directly identifying user data.

## Validation Coverage

The current unit coverage in `src/mastra/tools/get-user-data.test.ts` checks:

- SQL fence cleanup
- single-statement rejection
- non-read rejection
- placeholder replacement
- timeout shaping
- truncation behavior
