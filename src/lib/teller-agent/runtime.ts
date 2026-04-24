import { RequestContext } from "@mastra/core/request-context";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { createHash } from "node:crypto";
import type { MastraDBMessage } from "@mastra/core/agent";

export const AI_SDK_MESSAGE_VERSION = "v6" as const;

export function buildMemoryScope(userId: string) {
  return {
    thread: `teller-agent:${userId}`,
    resource: `teller-agent-chat:${userId}`,
  };
}

export function buildRequestContext(params: {
  userId: string;
  clerkUserId: string;
  authChannel: string;
}) {
  const requestContext = new RequestContext();

  requestContext.set("userId", params.userId);
  requestContext.set("clerkUserId", params.clerkUserId);
  requestContext.set("authChannel", params.authChannel);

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
  memory:
    | {
        recall: (args: {
          threadId: string;
          resourceId: string;
        }) => Promise<{ messages: MastraDBMessage[] } | null>;
      }
    | null
    | undefined;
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
