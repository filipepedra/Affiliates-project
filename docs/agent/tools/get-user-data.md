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

## Failure Codes

Structured `GetUserDataToolError` failures currently use these codes:

- `missing_auth_context`
- `invalid_sql`
- `rejected_non_read_query`
- `timeout`
- `execution_failure`

These codes are useful because the agent can retry once with a simpler query after a tool/query failure, while logs and telemetry still preserve the reason category.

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
