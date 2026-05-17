import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { tellerAgentChartPayloadSchema } from "@/lib/teller-agent/chart-payload";
import { isTellerAgentToolErrorMessage } from "@/lib/teller-agent/tool-errors";
import {
  TELLER_AGENT_LEGACY_THREAD_PREFIX,
  TELLER_AGENT_RESOURCE_PREFIX,
} from "@/lib/teller-agent/memory-constants";
import {
  ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
  ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT,
  ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE,
  type AdminTellerAgentConversationDetail,
  type AdminTellerAgentConversationDetailParams,
  type AdminTellerAgentConversationListParams,
  type AdminTellerAgentConversationListResult,
  type AdminTellerAgentConversationMessagePart,
  type AdminTellerAgentRedactedPayloadSummary,
} from "./teller-agent-conversations.types";

export {
  ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
  ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT,
  ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE,
  ADMIN_TELLER_AGENT_PERIOD_DAYS,
  type AdminTellerAgentConversationDetail,
  type AdminTellerAgentConversationDetailParams,
  type AdminTellerAgentConversationListItem,
  type AdminTellerAgentConversationListParams,
  type AdminTellerAgentConversationListResult,
  type AdminTellerAgentConversationMessage,
  type AdminTellerAgentConversationMessagePart,
  type AdminTellerAgentPeriodDays,
  type AdminTellerAgentRedactedPayloadSummary,
} from "./teller-agent-conversations.types";

type ConversationRow = {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  latestActivityAt: Date | string;
  messageCount: bigint | number | string;
  userMessageCount: bigint | number | string;
  lastUserMessageContent: unknown;
};

type DetailThreadRow = {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type MessageRow = {
  id: string;
  role: string;
  content: unknown;
  createdAt: Date | string;
};

type MessageCursorRow = {
  id: string;
  createdAt: Date | string;
};

function toIsoString(value: Date | string) {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toNumber(value: bigint | number | string) {
  return Number(value);
}

function titleOrFallback(title: string | null | undefined) {
  const trimmed = title?.trim();
  return trimmed ? trimmed : "Nova conversa";
}

function truncatePreview(text: string) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
}

function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, match => `\\${match}`);
}

function tryParseJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function parseMastraContent(content: unknown) {
  return typeof content === "string" ? tryParseJson(content) : content;
}

function summarizePayloadStructure(
  value: unknown
): AdminTellerAgentRedactedPayloadSummary["summary"] {
  if (Array.isArray(value)) {
    return { type: "array", itemCount: value.length };
  }

  if (value === null) {
    return { type: "null" };
  }

  if (typeof value === "object") {
    return {
      type: "object",
      keys: Object.keys(value as Record<string, unknown>).sort(),
    };
  }

  if (typeof value === "string") {
    return { type: "string", stringLength: value.length };
  }

  return { type: typeof value };
}

function redactAdminToolPayload(
  value: unknown
): AdminTellerAgentRedactedPayloadSummary {
  return {
    redacted: true,
    reason:
      "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
    summary: summarizePayloadStructure(value),
  };
}

type AdminTellerAgentToolMessagePart = Extract<
  AdminTellerAgentConversationMessagePart,
  { type: `tool-${string}` }
>;

function isAdminToolPart(
  part: AdminTellerAgentConversationMessagePart
): part is AdminTellerAgentToolMessagePart {
  return part.type.startsWith("tool-");
}

function isSemanticToolErrorOutput(output: unknown) {
  if (isTellerAgentToolErrorMessage(output)) {
    return true;
  }

  if (output === null || typeof output !== "object") {
    return false;
  }

  const record = output as { error?: unknown; ok?: unknown };

  return record.error === true || record.ok === false;
}

function getSemanticToolErrorText(output: unknown) {
  if (isTellerAgentToolErrorMessage(output)) {
    return output;
  }

  if (!isSemanticToolErrorOutput(output)) {
    return undefined;
  }

  const record = output as {
    message?: unknown;
    failure?: { message?: unknown };
  };

  if (typeof record.message === "string") {
    return record.message;
  }

  if (typeof record.failure?.message === "string") {
    return record.failure.message;
  }

  return "A ferramenta retornou erro.";
}

function normalizeAdminToolState(
  state: string | undefined,
  hasError: boolean
): string | undefined {
  if (state === "error" || hasError) {
    return "output-error";
  }

  if (state === "result") {
    return "output-available";
  }

  return state;
}

function getPreservedBuildChartPayload(value: unknown) {
  const parsed = tellerAgentChartPayloadSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
}

function sanitizeAdminToolPart(
  part: AdminTellerAgentConversationMessagePart
): AdminTellerAgentConversationMessagePart {
  if (!isAdminToolPart(part)) {
    return part;
  }

  const semanticErrorText = getSemanticToolErrorText(part.output);
  const errorText = part.errorText ?? semanticErrorText;
  const preservedChartInput =
    part.type === "tool-build_chart"
      ? getPreservedBuildChartPayload(part.input)
      : undefined;
  const normalizedState = normalizeAdminToolState(
    part.state,
    Boolean(errorText)
  );
  const shouldPreserveRecoverableChartState =
    part.type === "tool-build_chart" &&
    preservedChartInput !== undefined &&
    part.state === "output-available";
  const isErrorPart = normalizedState === "output-error";

  return {
    ...part,
    state: shouldPreserveRecoverableChartState ? part.state : normalizedState,
    input:
      part.input === undefined
        ? undefined
        : isErrorPart
          ? part.input
          : (preservedChartInput ?? redactAdminToolPayload(part.input)),
    // Error tool cards preserve raw input/output/error payloads for admin
    // debugging. Non-error generic tool outputs remain structurally redacted;
    // chart payloads stay visible for the shared renderer and chart-contract
    // debugging.
    output:
      part.output === undefined
        ? undefined
        : isErrorPart || part.type === "tool-build_chart"
          ? part.output
          : redactAdminToolPayload(part.output),
    errorText: errorText === undefined ? undefined : errorText,
  };
}

function readToolInvocationPart(
  record: Record<string, unknown>
): AdminTellerAgentConversationMessagePart[] {
  const toolInvocation = record.toolInvocation;

  if (!toolInvocation || typeof toolInvocation !== "object") {
    return [];
  }

  const invocation = toolInvocation as Record<string, unknown>;
  const toolName =
    typeof invocation.toolName === "string" ? invocation.toolName : null;

  if (!toolName) {
    return [];
  }

  const result = invocation.result ?? invocation.output;
  const input = invocation.args ?? invocation.input;
  const state = typeof invocation.state === "string" ? invocation.state : null;
  const semanticErrorText = getSemanticToolErrorText(result);
  const errorText =
    typeof invocation.errorText === "string"
      ? invocation.errorText
      : typeof invocation.error === "string"
        ? invocation.error
        : semanticErrorText;
  const isRecoverableBuildChartInvocation =
    toolName === "build_chart" &&
    state === "result" &&
    errorText !== undefined &&
    getPreservedBuildChartPayload(input) !== undefined;

  return [
    {
      type: `tool-${toolName}`,
      state: isRecoverableBuildChartInvocation
        ? "output-available"
        : normalizeAdminToolState(state ?? undefined, Boolean(errorText)),
      toolCallId:
        typeof invocation.toolCallId === "string"
          ? invocation.toolCallId
          : undefined,
      input,
      output: result,
      errorText,
    },
  ];
}

function normalizeMastraMessagePart(
  value: unknown
): AdminTellerAgentConversationMessagePart[] {
  if (typeof value === "string") {
    return value.trim() ? [{ type: "text", text: value }] : [];
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  if (Array.isArray(value)) {
    return value.flatMap(normalizeMastraMessagePart);
  }

  const record = value as Record<string, unknown>;
  const type = typeof record.type === "string" ? record.type : "";

  if (type === "text") {
    return typeof record.text === "string" && record.text.trim()
      ? [{ type: "text", text: record.text }]
      : [];
  }

  if (type === "reasoning") {
    return typeof record.text === "string" && record.text.trim()
      ? [
          {
            type: "reasoning",
            text: record.text,
            state: typeof record.state === "string" ? record.state : undefined,
          },
        ]
      : [];
  }

  if (type === "tool-invocation") {
    return readToolInvocationPart(record);
  }

  if (type.startsWith("tool-")) {
    return [
      {
        type: type as `tool-${string}`,
        state: typeof record.state === "string" ? record.state : undefined,
        toolCallId:
          typeof record.toolCallId === "string" ? record.toolCallId : undefined,
        input: record.input,
        output: record.output,
        errorText:
          typeof record.errorText === "string" ? record.errorText : undefined,
      },
    ];
  }

  if (record.parts) {
    return normalizeMastraMessagePart(record.parts);
  }

  if (typeof record.text === "string" && !type) {
    return record.text.trim() ? [{ type: "text", text: record.text }] : [];
  }

  return normalizeMastraMessagePart(record.content);
}

export function extractDisplayableMastraMessageParts(
  content: unknown
): AdminTellerAgentConversationMessagePart[] {
  return normalizeMastraMessagePart(parseMastraContent(content));
}

export function extractDisplayableMastraMessageText(content: unknown): string {
  return extractDisplayableMastraMessageParts(content)
    .flatMap(part => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function joinClauses(clauses: Prisma.Sql[]) {
  return clauses.reduce(
    (sql, clause) => Prisma.sql`${sql} AND ${clause}`,
    Prisma.sql`TRUE`
  );
}

function mapMessageRow(message: MessageRow) {
  // Admin-only transcripts preserve user/assistant narrative text so support can
  // inspect the conversation as experienced by the user; raw tool payloads are
  // sanitized separately below.
  const parts = extractDisplayableMastraMessageParts(message.content).map(
    sanitizeAdminToolPart
  );
  const text = parts
    .flatMap(part => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    id: message.id,
    role: message.role as "user" | "assistant",
    text,
    parts,
    createdAt: toIsoString(message.createdAt),
  };
}

export async function listAdminTellerAgentConversations(
  params: AdminTellerAgentConversationListParams = {}
): Promise<AdminTellerAgentConversationListResult> {
  const page = params.page ?? 1;
  const periodDays = params.periodDays ?? 90;
  const offset = (page - 1) * ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE;
  const search = params.search?.trim() ?? "";
  const userId = params.userId?.trim() ?? "";
  const threadId = params.threadId?.trim() ?? "";
  const activitySince = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);

  const clauses: Prisma.Sql[] = [
    Prisma.sql`t."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id`,
    Prisma.sql`t.id <> ${TELLER_AGENT_LEGACY_THREAD_PREFIX} || u.id`,
    Prisma.sql`(ma."latestActivityAt" >= ${activitySince} OR (ma."latestActivityAt" IS NULL AND t."updatedAt" >= ${activitySince}))`,
  ];

  if (search) {
    const searchPattern = `%${escapeLikePattern(search)}%`;
    clauses.push(
      Prisma.sql`(u.name ILIKE ${searchPattern} ESCAPE '\\' OR u.email ILIKE ${searchPattern} ESCAPE '\\')`
    );
  }

  if (userId) {
    clauses.push(Prisma.sql`u.id = ${userId}`);
  }

  if (threadId) {
    clauses.push(Prisma.sql`t.id = ${threadId}`);
  }

  const where = joinClauses(clauses);

  const [rows, countRows] = await Promise.all([
    prisma.$queryRaw<ConversationRow[]>(Prisma.sql`
      SELECT
        t.id AS "threadId",
        u.id AS "userId",
        u.name AS "userName",
        u.email AS "userEmail",
        t.title,
        t."createdAt",
        t."updatedAt",
        COALESCE(ma."latestActivityAt", t."updatedAt") AS "latestActivityAt",
        COALESCE(ma."messageCount", 0) AS "messageCount",
        COALESCE(ma."userMessageCount", 0) AS "userMessageCount",
        ma."lastUserMessageContent"
      FROM mastra_threads t
      JOIN "User" u ON t."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
      LEFT JOIN LATERAL (
        SELECT
          MAX(m."createdAt") AS "latestActivityAt",
          COUNT(*) AS "messageCount",
          COUNT(*) FILTER (WHERE m.role = 'user') AS "userMessageCount",
          (ARRAY_AGG(m.content ORDER BY m."createdAt" DESC, m.id DESC) FILTER (WHERE m.role = 'user'))[1] AS "lastUserMessageContent"
        FROM mastra_messages m
        WHERE m.thread_id = t.id
          AND m."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
      ) ma ON TRUE
      WHERE ${where}
      ORDER BY COALESCE(ma."latestActivityAt", t."updatedAt") DESC, t.id ASC
      LIMIT ${ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE} OFFSET ${offset}
    `),
    prisma.$queryRaw<Array<{ total: bigint | number | string }>>(Prisma.sql`
      SELECT COUNT(*) AS total
      FROM mastra_threads t
      JOIN "User" u ON t."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
      LEFT JOIN LATERAL (
        SELECT MAX(m."createdAt") AS "latestActivityAt"
        FROM mastra_messages m
        WHERE m.thread_id = t.id
          AND m."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
      ) ma ON TRUE
      WHERE ${where}
    `),
  ]);

  const total = toNumber(countRows[0]?.total ?? 0);

  return {
    conversations: rows.map(row => {
      const previewText = extractDisplayableMastraMessageText(
        row.lastUserMessageContent
      );

      return {
        threadId: row.threadId,
        userId: row.userId,
        userName: row.userName,
        userEmail: row.userEmail,
        title: titleOrFallback(row.title),
        createdAt: toIsoString(row.createdAt),
        updatedAt: toIsoString(row.updatedAt),
        latestActivityAt: toIsoString(row.latestActivityAt),
        messageCount: toNumber(row.messageCount),
        userMessageCount: toNumber(row.userMessageCount),
        lastUserMessagePreview: previewText
          ? truncatePreview(previewText)
          : null,
      };
    }),
    pagination: {
      page,
      pageSize: ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE,
      total,
      totalPages: Math.max(
        1,
        Math.ceil(total / ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE)
      ),
    },
    filters: { periodDays, search, userId, threadId },
  };
}

export async function getAdminTellerAgentConversationDetail(
  threadId: string,
  params: AdminTellerAgentConversationDetailParams = {}
): Promise<AdminTellerAgentConversationDetail | null> {
  const limit = Math.min(
    Math.max(
      params.limit ?? ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
      1
    ),
    ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT
  );

  const [thread] = await prisma.$queryRaw<DetailThreadRow[]>(Prisma.sql`
    SELECT
      t.id AS "threadId",
      u.id AS "userId",
      u.name AS "userName",
      u.email AS "userEmail",
      t.title,
      t."createdAt",
      t."updatedAt"
    FROM mastra_threads t
    JOIN "User" u ON t."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
    WHERE t.id = ${threadId}
      AND t."resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || u.id
      AND t.id <> ${TELLER_AGENT_LEGACY_THREAD_PREFIX} || u.id
    LIMIT 1
  `);

  if (!thread) {
    return null;
  }

  const beforeMessageId = params.beforeMessageId?.trim();
  const [cursor] = beforeMessageId
    ? await prisma.$queryRaw<MessageCursorRow[]>(Prisma.sql`
        SELECT "createdAt", id
        FROM mastra_messages
        WHERE id = ${beforeMessageId}
          AND thread_id = ${threadId}
          AND "resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || ${thread.userId}
        LIMIT 1
      `)
    : [];
  const cursorClause = cursor
    ? Prisma.sql`AND ("createdAt", id) < (${cursor.createdAt}, ${cursor.id})`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<MessageRow[]>(Prisma.sql`
    SELECT id, role, content, "createdAt"
    FROM (
      SELECT id, role, content, "createdAt"
      FROM mastra_messages
      WHERE thread_id = ${threadId}
        AND "resourceId" = ${TELLER_AGENT_RESOURCE_PREFIX} || ${thread.userId}
        AND role IN ('user', 'assistant')
        ${cursorClause}
      ORDER BY "createdAt" DESC, id DESC
      LIMIT ${limit + 1}
    ) recent_messages
    ORDER BY "createdAt" ASC, id ASC
  `);

  const hasMore = rows.length > limit;
  const messages = (hasMore ? rows.slice(1) : rows)
    .map(mapMessageRow)
    .filter(message => message.parts.length > 0);

  return {
    threadId: thread.threadId,
    userId: thread.userId,
    userName: thread.userName,
    userEmail: thread.userEmail,
    title: titleOrFallback(thread.title),
    createdAt: toIsoString(thread.createdAt),
    updatedAt: toIsoString(thread.updatedAt),
    messages,
    pagination: {
      limit,
      hasMore,
      nextBeforeMessageId: hasMore ? (messages[0]?.id ?? null) : null,
    },
  };
}

export async function recordAdminTellerAgentConversationAccessAudit(params: {
  adminUserId: string;
  targetUserId: string;
  threadId: string;
  beforeMessageId?: string;
  messageLimit: number;
  returnedMessageCount: number;
  hasMore: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}) {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO admin_teller_agent_conversation_access_audits (
      id,
      "adminUserId",
      "targetUserId",
      "threadId",
      "beforeMessageId",
      "messageLimit",
      "returnedMessageCount",
      "hasMore",
      "ipAddress",
      "userAgent",
      "requestId",
      "createdAt"
    ) VALUES (
      ${randomUUID()},
      ${params.adminUserId},
      ${params.targetUserId},
      ${params.threadId},
      ${params.beforeMessageId ?? null},
      ${params.messageLimit},
      ${params.returnedMessageCount},
      ${params.hasMore},
      ${params.ipAddress ?? null},
      ${params.userAgent ?? null},
      ${params.requestId ?? null},
      NOW()
    )
  `);
}
