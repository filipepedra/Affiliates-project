import { Prisma } from "@prisma/client";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { prisma } from "@/lib/prisma";
import { hashTellerAgentUserRef } from "@/lib/teller-agent/observability";
import { throwOnMastraToolValidationError } from "./tool-validation-error";

const TOOL_TIMEOUT_MS = 5_000;
const TOOL_ROW_LIMIT = 200;
const TOOL_SENTINEL_LIMIT = TOOL_ROW_LIMIT + 1;
const CURRENT_USER_PLACEHOLDER = "{{current_user_id}}";
const SQL_CODE_FENCE_PATTERN = /```(?:sql)?\s*([\s\S]*?)```/gi;
const SQL_BLOCKLIST_PATTERN =
  /\b(insert|update|delete|alter|drop|create|truncate|grant|revoke|comment|merge|call|copy|refresh|reindex|vacuum|analyze|do)\b/i;
const SQL_TABLE_PATTERN = /\b(?:from|join)\s+"?([A-Za-z_][A-Za-z0-9_]*)"?/gi;

const tellerAgentRequestContextSchema = z.object({
  userId: z.string().min(1),
  clerkUserId: z.string().min(1),
  authChannel: z.string().optional(),
});

const getUserDataInputSchema = z.object({
  sql: z.string().min(1),
});

const getUserDataOutputSchema = z.object({
  rows: z.array(z.unknown()),
  rowCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
});

export type TellerAgentRequestContext = z.infer<
  typeof tellerAgentRequestContextSchema
>;

export type GetUserDataResult = z.infer<typeof getUserDataOutputSchema>;

export type GetUserDataToolErrorCode =
  | "missing_auth_context"
  | "invalid_sql"
  | "rejected_non_read_query"
  | "timeout"
  | "execution_failure";

export class GetUserDataToolError extends Error {
  readonly code: GetUserDataToolErrorCode;
  readonly queryRejected: boolean;
  readonly timedOut: boolean;

  constructor(
    code: GetUserDataToolErrorCode,
    message: string,
    options?: {
      cause?: unknown;
      queryRejected?: boolean;
      timedOut?: boolean;
    }
  ) {
    super(message, { cause: options?.cause });
    this.name = "GetUserDataToolError";
    this.code = code;
    this.queryRejected = options?.queryRejected ?? false;
    this.timedOut = options?.timedOut ?? false;
  }
}

function stripSqlMarkdownFences(sql: string) {
  const stripped = sql.replace(SQL_CODE_FENCE_PATTERN, "$1");
  return stripped.replace(/\r\n/g, "\n").trim();
}

function normalizeSql(sql: string) {
  return stripSqlMarkdownFences(sql).replace(/;\s*$/, "").trim();
}

function validateSql(sql: string) {
  if (!sql) {
    throw new GetUserDataToolError(
      "invalid_sql",
      "Nao consegui executar a consulta porque o SQL veio vazio."
    );
  }

  if (sql.includes(";")) {
    throw new GetUserDataToolError(
      "invalid_sql",
      "Nao consegui executar a consulta porque apenas uma instrucao SQL e permitida.",
      { queryRejected: true }
    );
  }

  if (!/^\s*(select|with)\b/i.test(sql)) {
    throw new GetUserDataToolError(
      "rejected_non_read_query",
      "So aceito consultas de leitura com SELECT ou WITH seguido de SELECT.",
      { queryRejected: true }
    );
  }

  if (SQL_BLOCKLIST_PATTERN.test(sql)) {
    throw new GetUserDataToolError(
      "rejected_non_read_query",
      "Recusei a consulta porque ela parece tentar modificar dados.",
      { queryRejected: true }
    );
  }

  if (!sql.includes(CURRENT_USER_PLACEHOLDER)) {
    throw new GetUserDataToolError(
      "invalid_sql",
      `A consulta precisa incluir o placeholder ${CURRENT_USER_PLACEHOLDER} para filtrar o usuario autenticado.`,
      { queryRejected: true }
    );
  }
}

function injectCurrentUserPlaceholder(sql: string) {
  return sql
    .replace(new RegExp(`'${CURRENT_USER_PLACEHOLDER}'`, "g"), "$1")
    .replace(
      new RegExp(CURRENT_USER_PLACEHOLDER.replace(/[{}]/g, "\\$&"), "g"),
      "$1"
    );
}

function toJsonSafeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Prisma.Decimal) {
    return value.toNumber();
  }

  if (Array.isArray(value)) {
    return value.map(item => toJsonSafeValue(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        toJsonSafeValue(nestedValue),
      ])
    );
  }

  return value;
}

function buildClampedSql(sql: string) {
  return `SELECT * FROM (${sql}) AS teller_agent_result LIMIT ${TOOL_SENTINEL_LIMIT}`;
}

function inferReferencedTables(sql: string) {
  const tables = new Set<string>();
  let match: RegExpExecArray | null = null;

  while ((match = SQL_TABLE_PATTERN.exec(sql)) !== null) {
    const tableName = match[1];
    if (tableName) {
      tables.add(tableName);
    }
  }

  return Array.from(tables).sort();
}

function isTimeoutError(error: unknown) {
  const message =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();

  return (
    message.includes("statement timeout") ||
    message.includes("transaction already closed") ||
    message.includes("timed out") ||
    message.includes("timeout")
  );
}

async function runReadOnlySql(sql: string, userId: string) {
  return prisma.$transaction(
    async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe(
        `SET LOCAL statement_timeout = ${TOOL_TIMEOUT_MS}`
      );

      return tx.$queryRawUnsafe<unknown[]>(sql, userId);
    },
    {
      maxWait: 1_000,
      timeout: TOOL_TIMEOUT_MS + 1_000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    }
  );
}

export async function executeGetUserData(
  input: z.infer<typeof getUserDataInputSchema>,
  requestContext?: { get: (key: keyof TellerAgentRequestContext) => unknown }
): Promise<GetUserDataResult> {
  const contextParse = tellerAgentRequestContextSchema.safeParse({
    userId: requestContext?.get("userId"),
    clerkUserId: requestContext?.get("clerkUserId"),
    authChannel: requestContext?.get("authChannel"),
  });

  if (!contextParse.success) {
    const error = new GetUserDataToolError(
      "missing_auth_context",
      "Nao consegui acessar o contexto autenticado para consultar seus dados."
    );

    throw error;
  }

  const { userId, authChannel } = contextParse.data;
  const normalizedSql = normalizeSql(input.sql);
  const userRef = hashTellerAgentUserRef(userId);

  try {
    validateSql(normalizedSql);
  } catch (error) {
    if (error instanceof GetUserDataToolError) {
      console.warn("[teller-agent][get_user_data] query_rejected", {
        failureCode: error.code,
        queryRejected: error.queryRejected,
        authChannel: authChannel ?? "unknown",
        userRef,
      });
    }

    throw error;
  }

  const scopedSql = injectCurrentUserPlaceholder(normalizedSql);
  const clampedSql = buildClampedSql(scopedSql);
  const referencedTables = inferReferencedTables(normalizedSql);
  const startedAt = Date.now();

  try {
    const rows = await runReadOnlySql(clampedSql, userId);
    const truncated = rows.length > TOOL_ROW_LIMIT;
    const safeRows = (truncated ? rows.slice(0, TOOL_ROW_LIMIT) : rows).map(
      row => toJsonSafeValue(row)
    );
    const durationMs = Date.now() - startedAt;

    console.info("[teller-agent][get_user_data] query_completed", {
      authChannel: authChannel ?? "unknown",
      durationMs,
      referencedTables,
      timedOut: false,
      truncated,
      userRef,
    });

    return {
      rows: safeRows,
      rowCount: safeRows.length,
      truncated,
    };
  } catch (error) {
    const timedOut = isTimeoutError(error);
    const toolError =
      error instanceof GetUserDataToolError
        ? error
        : new GetUserDataToolError(
            timedOut ? "timeout" : "execution_failure",
            timedOut
              ? "A consulta demorou demais e foi interrompida. Tente uma versao mais simples."
              : "Nao consegui executar a consulta no banco agora.",
            {
              cause: error,
              timedOut,
            }
          );

    console.warn("[teller-agent][get_user_data] query_failed", {
      authChannel: authChannel ?? "unknown",
      durationMs: Date.now() - startedAt,
      failureCode: toolError.code,
      referencedTables,
      timedOut,
      userRef,
    });

    throw toolError;
  }
}

export const getUserDataTool = throwOnMastraToolValidationError(
  createTool({
    id: TELLER_AGENT_ANALYTICS.toolId,
    description:
      "Executa uma consulta SQL somente leitura no banco do usuario autenticado. Exige o placeholder {{current_user_id}} no filtro de usuario.",
    inputSchema: getUserDataInputSchema,
    outputSchema: getUserDataOutputSchema,
    requestContextSchema: tellerAgentRequestContextSchema,
    execute: async (inputData, context) =>
      executeGetUserData(inputData, context?.requestContext),
  }),
  "Não consegui executar a consulta porque os argumentos recebidos são inválidos."
);

export const __private__ = {
  TOOL_ROW_LIMIT,
  TOOL_TIMEOUT_MS,
  buildClampedSql,
  inferReferencedTables,
  injectCurrentUserPlaceholder,
  normalizeSql,
  stripSqlMarkdownFences,
  validateSql,
};
