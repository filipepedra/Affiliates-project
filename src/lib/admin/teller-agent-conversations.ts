import { prisma } from "@/lib/prisma";

export const ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE = 50;
export const ADMIN_TELLER_AGENT_PERIOD_DAYS = [7, 30, 90] as const;

export type AdminTellerAgentPeriodDays =
  (typeof ADMIN_TELLER_AGENT_PERIOD_DAYS)[number];

export interface AdminTellerAgentConversationListParams {
  page?: number;
  periodDays?: AdminTellerAgentPeriodDays;
  search?: string;
  userId?: string;
  threadId?: string;
}

export interface AdminTellerAgentConversationListItem {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  latestActivityAt: string;
  messageCount: number;
  userMessageCount: number;
  lastUserMessagePreview: string | null;
}

export interface AdminTellerAgentConversationDetail {
  threadId: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AdminTellerAgentConversationMessage[];
}

export type AdminTellerAgentConversationMessagePart =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "reasoning";
      text: string;
      state?: string;
    }
  | {
      type: `tool-${string}`;
      state?: string;
      toolCallId?: string;
      input?: unknown;
      output?: unknown;
      errorText?: string;
    };

export interface AdminTellerAgentConversationMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  parts: AdminTellerAgentConversationMessagePart[];
  createdAt: string;
}

export interface AdminTellerAgentConversationListResult {
  conversations: AdminTellerAgentConversationListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filters: {
    periodDays: AdminTellerAgentPeriodDays;
    search: string;
    userId: string;
    threadId: string;
  };
}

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

function toIsoString(value: Date | string) {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toNumber(value: bigint | number | string) {
  return typeof value === "bigint" ? Number(value) : Number(value);
}

function titleOrFallback(title: string | null | undefined) {
  const trimmed = title?.trim();
  return trimmed ? trimmed : "Nova conversa";
}

function truncatePreview(text: string) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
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
  const state = typeof invocation.state === "string" ? invocation.state : null;

  return [
    {
      type: `tool-${toolName}`,
      state: state === "result" ? "output-available" : (state ?? undefined),
      toolCallId:
        typeof invocation.toolCallId === "string"
          ? invocation.toolCallId
          : undefined,
      input: invocation.args ?? invocation.input,
      output: result,
      errorText:
        typeof invocation.errorText === "string"
          ? invocation.errorText
          : typeof invocation.error === "string"
            ? invocation.error
            : undefined,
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

  if (type === "tool-invocation") {
    return readToolInvocationPart(record);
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

  const values: unknown[] = [activitySince];
  const clauses = [
    `t."resourceId" = 'teller-agent-chat:' || u.id`,
    `t.id <> 'teller-agent:' || u.id`,
    `COALESCE(ma."latestActivityAt", t."updatedAt") >= $1`,
  ];

  if (search) {
    values.push(`%${search}%`);
    clauses.push(
      `(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length})`
    );
  }

  if (userId) {
    values.push(userId);
    clauses.push(`u.id = $${values.length}`);
  }

  if (threadId) {
    values.push(threadId);
    clauses.push(`t.id = $${values.length}`);
  }

  const where = clauses.join(" AND ");
  const countValues = [...values];
  values.push(ADMIN_TELLER_AGENT_CONVERSATIONS_PAGE_SIZE, offset);
  const limitParam = values.length - 1;
  const offsetParam = values.length;

  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe<ConversationRow[]>(
      `
        WITH message_activity AS (
          SELECT
            thread_id,
            MAX("createdAt") AS "latestActivityAt",
            COUNT(*) AS "messageCount",
            COUNT(*) FILTER (WHERE role = 'user') AS "userMessageCount",
            (ARRAY_AGG(content ORDER BY "createdAt" DESC, id DESC) FILTER (WHERE role = 'user'))[1] AS "lastUserMessageContent"
          FROM mastra_messages
          GROUP BY thread_id
        )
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
        JOIN "User" u ON t."resourceId" = 'teller-agent-chat:' || u.id
        LEFT JOIN message_activity ma ON ma.thread_id = t.id
        WHERE ${where}
        ORDER BY COALESCE(ma."latestActivityAt", t."updatedAt") DESC, t.id ASC
        LIMIT $${limitParam} OFFSET $${offsetParam}
      `,
      ...values
    ),
    prisma.$queryRawUnsafe<Array<{ total: bigint | number | string }>>(
      `
        WITH message_activity AS (
          SELECT thread_id, MAX("createdAt") AS "latestActivityAt"
          FROM mastra_messages
          GROUP BY thread_id
        )
        SELECT COUNT(*) AS total
        FROM mastra_threads t
        JOIN "User" u ON t."resourceId" = 'teller-agent-chat:' || u.id
        LEFT JOIN message_activity ma ON ma.thread_id = t.id
        WHERE ${where}
      `,
      ...countValues
    ),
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
  threadId: string
): Promise<AdminTellerAgentConversationDetail | null> {
  const [thread] = await prisma.$queryRawUnsafe<DetailThreadRow[]>(
    `
      SELECT
        t.id AS "threadId",
        u.id AS "userId",
        u.name AS "userName",
        u.email AS "userEmail",
        t.title,
        t."createdAt",
        t."updatedAt"
      FROM mastra_threads t
      JOIN "User" u ON t."resourceId" = 'teller-agent-chat:' || u.id
      WHERE t.id = $1
        AND t."resourceId" = 'teller-agent-chat:' || u.id
        AND t.id <> 'teller-agent:' || u.id
      LIMIT 1
    `,
    threadId
  );

  if (!thread) {
    return null;
  }

  const messages = await prisma.$queryRawUnsafe<MessageRow[]>(
    `
      SELECT id, role, content, "createdAt"
      FROM mastra_messages
      WHERE thread_id = $1
        AND "resourceId" = 'teller-agent-chat:' || $2
        AND role IN ('user', 'assistant')
      ORDER BY "createdAt" ASC, id ASC
    `,
    threadId,
    thread.userId
  );

  return {
    threadId: thread.threadId,
    userId: thread.userId,
    userName: thread.userName,
    userEmail: thread.userEmail,
    title: titleOrFallback(thread.title),
    createdAt: toIsoString(thread.createdAt),
    updatedAt: toIsoString(thread.updatedAt),
    messages: messages
      .map(message => {
        const parts = extractDisplayableMastraMessageParts(message.content);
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
      })
      .filter(message => message.parts.length > 0),
  };
}
