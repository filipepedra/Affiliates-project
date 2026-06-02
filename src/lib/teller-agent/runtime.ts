import { RequestContext } from "@mastra/core/request-context";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { createHash, randomUUID } from "node:crypto";
import type { MastraDBMessage } from "@mastra/core/agent";
import type { StorageThreadType } from "@mastra/core/memory";
import {
  TELLER_AGENT_LEGACY_THREAD_PREFIX,
  TELLER_AGENT_RESOURCE_PREFIX,
} from "./memory-constants";

export {
  TELLER_AGENT_LEGACY_THREAD_PREFIX,
  TELLER_AGENT_RESOURCE_PREFIX,
} from "./memory-constants";

export const AI_SDK_MESSAGE_VERSION = "v6" as const;
export const THREAD_EXPIRY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_THREAD_TITLE = "Nova conversa";

export type TellerAgentThreadMetadata = {
  active?: boolean;
  lastUserMessageAt?: string;
  selectedAt?: string;
  origin?: "legacy" | "drawer" | "manual";
  legacyMigrated?: boolean;
};

export type TellerAgentMemory = {
  recall: (args: {
    threadId: string;
    resourceId: string;
  }) => Promise<{ messages: MastraDBMessage[] } | null>;
  getThreadById: (args: {
    threadId: string;
  }) => Promise<StorageThreadType | null>;
  listThreads: (args: {
    filter?: { resourceId?: string; metadata?: Record<string, unknown> };
    perPage?: number | false;
  }) => Promise<{ threads: StorageThreadType[] }>;
  createThread: (args: {
    threadId?: string;
    resourceId: string;
    title?: string;
    metadata?: Record<string, unknown>;
  }) => Promise<StorageThreadType>;
  updateThread: (args: {
    id: string;
    title: string;
    metadata: Record<string, unknown>;
  }) => Promise<StorageThreadType>;
  saveMessages: (args: {
    messages: MastraDBMessage[];
  }) => Promise<{ messages: MastraDBMessage[] } | void>;
};

export function buildMemoryScope(userId: string) {
  return {
    resource: `${TELLER_AGENT_RESOURCE_PREFIX}${userId}`,
  };
}

export function buildLegacyThreadId(userId: string) {
  return `${TELLER_AGENT_LEGACY_THREAD_PREFIX}${userId}`;
}

export function buildRequestContext(params: {
  userId: string;
  clerkUserId: string;
  authChannel: string;
  threadId?: string;
}) {
  const requestContext = new RequestContext();

  requestContext.set("userId", params.userId);
  requestContext.set("clerkUserId", params.clerkUserId);
  requestContext.set("authChannel", params.authChannel);

  if (params.threadId) {
    requestContext.set("threadId", params.threadId);
  }

  return requestContext;
}

export function isNoPreviousMessagesError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const errorWithCode = error as Error & { code?: unknown; status?: unknown };

  if (errorWithCode.code === "NO_PREVIOUS_MESSAGES") {
    return true;
  }

  if (errorWithCode.status === 404) {
    return true;
  }

  return (
    /no previous/i.test(error.message) ||
    /thread .* not found/i.test(error.message) ||
    /no thread found with id/i.test(error.message)
  );
}

export async function recallThreadMessages(params: {
  memory: Pick<TellerAgentMemory, "recall"> | null | undefined;
  threadId: string;
  resourceId: string;
}) {
  try {
    const response = await params.memory?.recall({
      threadId: params.threadId,
      resourceId: params.resourceId,
    });

    return response?.messages ?? [];
  } catch (error) {
    if (isNoPreviousMessagesError(error)) {
      return [];
    }

    throw error;
  }
}

export function toUiMessages(messages: MastraDBMessage[]) {
  return toAISdkMessages(normalizeStoredMessages(messages), {
    version: AI_SDK_MESSAGE_VERSION,
  });
}

function getThreadMetadata(
  thread: StorageThreadType | null | undefined
): TellerAgentThreadMetadata {
  return (thread?.metadata ?? {}) as TellerAgentThreadMetadata;
}

function mergeThreadMetadata(
  thread: StorageThreadType,
  metadata: TellerAgentThreadMetadata
) {
  return {
    ...(thread.metadata ?? {}),
    ...metadata,
  };
}

function getThreadRecencyTime(thread: StorageThreadType) {
  const metadata = getThreadMetadata(thread);
  const candidates = [
    metadata.lastUserMessageAt,
    metadata.selectedAt,
    thread.updatedAt?.toISOString?.(),
    thread.createdAt?.toISOString?.(),
  ];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }

    const parsed = Date.parse(candidate);

    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  return 0;
}

export function isThreadExpired(thread: StorageThreadType, now = new Date()) {
  const metadata = getThreadMetadata(thread);
  const expirySource = metadata.lastUserMessageAt ?? thread.createdAt;
  const timestamp =
    expirySource instanceof Date
      ? expirySource.getTime()
      : Date.parse(String(expirySource));

  if (Number.isNaN(timestamp)) {
    return true;
  }

  return now.getTime() - timestamp >= THREAD_EXPIRY_MS;
}

export function sortThreadsByRecency(threads: StorageThreadType[]) {
  return [...threads].sort(
    (left, right) => getThreadRecencyTime(right) - getThreadRecencyTime(left)
  );
}

export async function listUserThreads(params: {
  memory: Pick<TellerAgentMemory, "listThreads">;
  resourceId: string;
}) {
  const result = await params.memory.listThreads({
    filter: { resourceId: params.resourceId },
    perPage: false,
  });

  return sortThreadsByRecency(result.threads ?? []);
}

async function updateThreadMetadata(params: {
  memory: Pick<TellerAgentMemory, "updateThread">;
  thread: StorageThreadType;
  metadata: TellerAgentThreadMetadata;
}) {
  return params.memory.updateThread({
    id: params.thread.id,
    title: params.thread.title ?? "",
    metadata: mergeThreadMetadata(params.thread, params.metadata),
  });
}

export async function migrateLegacyThreadMetadata(params: {
  memory: Pick<TellerAgentMemory, "getThreadById" | "updateThread">;
  userId: string;
  resourceId: string;
}) {
  const legacyThreadId = buildLegacyThreadId(params.userId);
  const legacyThread = await params.memory.getThreadById({
    threadId: legacyThreadId,
  });

  if (!legacyThread || legacyThread.resourceId !== params.resourceId) {
    return null;
  }

  const metadata = getThreadMetadata(legacyThread);

  if (metadata.legacyMigrated && metadata.origin === "legacy") {
    return legacyThread;
  }

  console.info("[teller-agent][threads]", {
    event: "legacy_migration",
    userId: params.userId,
    threadId: legacyThread.id,
  });

  return updateThreadMetadata({
    memory: params.memory,
    thread: legacyThread,
    metadata: {
      origin: "legacy",
      legacyMigrated: true,
      active: metadata.active,
      selectedAt: metadata.selectedAt,
      lastUserMessageAt: metadata.lastUserMessageAt,
    },
  });
}

export async function validateUserThread(params: {
  memory: Pick<TellerAgentMemory, "getThreadById">;
  threadId: string;
  resourceId: string;
}) {
  const thread = await params.memory.getThreadById({
    threadId: params.threadId,
  });

  if (!thread || thread.resourceId !== params.resourceId) {
    return null;
  }

  return thread;
}

export async function createUserThread(params: {
  memory: Pick<
    TellerAgentMemory,
    "createThread" | "updateThread" | "listThreads"
  >;
  userId: string;
  resourceId: string;
  origin: "drawer" | "manual";
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const existingThreads = await listUserThreads({
    memory: params.memory,
    resourceId: params.resourceId,
  });

  await Promise.all(
    existingThreads
      .filter(thread => getThreadMetadata(thread).active)
      .map(thread =>
        updateThreadMetadata({
          memory: params.memory,
          thread,
          metadata: { active: false },
        })
      )
  );

  const thread = await params.memory.createThread({
    threadId: `${TELLER_AGENT_LEGACY_THREAD_PREFIX}${params.userId}:${randomUUID()}`,
    resourceId: params.resourceId,
    metadata: {
      active: true,
      selectedAt: now.toISOString(),
      origin: params.origin,
    },
  });

  console.info("[teller-agent][threads]", {
    event: "thread_created",
    userId: params.userId,
    threadId: thread.id,
    origin: params.origin,
  });

  return thread;
}

export async function selectUserThread(params: {
  memory: Pick<TellerAgentMemory, "listThreads" | "updateThread">;
  userId: string;
  resourceId: string;
  thread: StorageThreadType;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const threads = await listUserThreads({
    memory: params.memory,
    resourceId: params.resourceId,
  });
  let selectedThread = params.thread;

  const updatedThreads = await Promise.all(
    threads.flatMap(thread => {
      const metadata = getThreadMetadata(thread);
      const isSelected = thread.id === params.thread.id;

      if (!isSelected && !metadata.active) {
        return [];
      }

      return updateThreadMetadata({
        memory: params.memory,
        thread,
        metadata: {
          active: isSelected,
          selectedAt: isSelected ? now.toISOString() : metadata.selectedAt,
        },
      });
    })
  );

  selectedThread =
    updatedThreads.find(thread => thread.id === params.thread.id) ??
    selectedThread;

  console.info("[teller-agent][threads]", {
    event: "thread_selected",
    userId: params.userId,
    threadId: params.thread.id,
  });

  return selectedThread;
}

export async function updateThreadLastUserMessageAt(params: {
  memory: Pick<TellerAgentMemory, "getThreadById" | "updateThread">;
  threadId: string;
  resourceId: string;
  at?: Date;
}) {
  const thread = await validateUserThread({
    memory: params.memory,
    threadId: params.threadId,
    resourceId: params.resourceId,
  });

  if (!thread) {
    return null;
  }

  return updateThreadMetadata({
    memory: params.memory,
    thread,
    metadata: {
      lastUserMessageAt: (params.at ?? new Date()).toISOString(),
      active: true,
    },
  });
}

export async function resolveActiveThread(params: {
  memory: Pick<
    TellerAgentMemory,
    "getThreadById" | "listThreads" | "createThread" | "updateThread"
  >;
  userId: string;
  resourceId: string;
  entrypoint: "drawer";
  now?: Date;
}) {
  const now = params.now ?? new Date();

  await migrateLegacyThreadMetadata(params);

  const threads = await listUserThreads({
    memory: params.memory,
    resourceId: params.resourceId,
  });
  const activeThread = threads.find(thread => getThreadMetadata(thread).active);

  if (activeThread && !isThreadExpired(activeThread, now)) {
    return { thread: activeThread, created: false };
  }

  if (activeThread) {
    console.info("[teller-agent][threads]", {
      event: "thread_expired",
      userId: params.userId,
      threadId: activeThread.id,
      reason: "older_than_24h",
    });
  }

  const thread = await createUserThread({
    memory: params.memory,
    userId: params.userId,
    resourceId: params.resourceId,
    origin: "drawer",
    now,
  });

  return { thread, created: true };
}

export function serializeThread(thread: StorageThreadType) {
  return {
    id: thread.id,
    title: thread.title || DEFAULT_THREAD_TITLE,
    resourceId: thread.resourceId,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    metadata: getThreadMetadata(thread),
  };
}

function parseSerializedMessageContent(content: unknown) {
  if (typeof content !== "string") {
    return content;
  }

  try {
    const parsed = JSON.parse(content);

    if (parsed && typeof parsed === "object") {
      return parsed;
    }
  } catch {
    return content;
  }

  return content;
}

function normalizeStoredMessages(messages: MastraDBMessage[]) {
  return messages.map(message => ({
    ...message,
    content: parseSerializedMessageContent(
      (message as MastraDBMessage & { content: unknown }).content
    ),
  })) as MastraDBMessage[];
}

export function createBootstrapMessageId(threadId: string) {
  const threadHash = createHash("sha256").update(threadId).digest("hex");

  return `bootstrap:${threadHash.slice(0, 24)}`;
}

export function createBootstrapAssistantMessage(params: {
  id: string;
  text: string;
  threadId: string;
  resourceId: string;
  createdAt?: Date;
}): MastraDBMessage {
  const createdAt = params.createdAt ?? new Date();

  return {
    id: params.id,
    role: "assistant",
    threadId: params.threadId,
    resourceId: params.resourceId,
    createdAt,
    type: "v2",
    content: {
      format: 2,
      content: params.text,
      parts: [
        {
          type: "text",
          text: params.text,
        },
      ],
    },
  };
}
