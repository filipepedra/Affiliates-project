import { NextResponse } from "next/server";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import { TELLER_AGENT_BOOTSTRAP_PROVIDER_OPTIONS } from "@/lib/teller-agent/provider-options";
import {
  buildMemoryScope,
  buildRequestContext,
  createBootstrapAssistantMessage,
  createBootstrapMessageId,
  recallThreadMessages,
  type TellerAgentMemory,
  toUiMessages,
  validateUserThread,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";

const BOOTSTRAP_PROMPT_BASE = [
  "Inicie a conversa com uma saudacao breve em PT-BR.",
  "Seja acolhedor, curto e nao faca afirmacoes factuais sobre a vida financeira do usuario.",
  "Nao use ferramentas e nao invente dados.",
].join(" ");

const bootstrapParamsSchema = z.object({
  threadId: z.string().min(1),
});

function logBootstrapEvent(
  event:
    | "bootstrap_skipped_existing_history"
    | "bootstrap_created"
    | "bootstrap_race_reconciled"
    | "bootstrap_duplicate_unresolved"
    | "bootstrap_failed",
  metadata: Record<string, unknown>
) {
  const payload = {
    ...metadata,
    event,
  };

  if (
    event === "bootstrap_failed" ||
    event === "bootstrap_duplicate_unresolved"
  ) {
    console.error("[teller-agent][bootstrap]", payload);
    return;
  }

  console.info("[teller-agent][bootstrap]", payload);
}

function getBootstrapFirstName(userName: string | null | undefined) {
  const normalizedName = userName
    ?.trim()
    .replace(/[^A-Za-zÀ-ÿ' -]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);

  if (!normalizedName) {
    return null;
  }

  return normalizedName.split(" ")[0] || null;
}

function getBootstrapContentText(content: unknown) {
  const parsedContent =
    typeof content === "string" ? parseBootstrapContent(content) : content;

  if (!parsedContent || typeof parsedContent !== "object") {
    return null;
  }

  const messageContent = parsedContent as {
    content?: unknown;
    parts?: Array<{ type?: unknown; text?: unknown }>;
  };

  if (typeof messageContent.content === "string") {
    return messageContent.content;
  }

  const firstTextPart = messageContent.parts?.find(
    part => part.type === "text" && typeof part.text === "string"
  );

  return firstTextPart?.text ?? null;
}

function parseBootstrapContent(content: string) {
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return content;
  }
}

function buildBootstrapPrompt(userName: string | null | undefined) {
  const firstName = getBootstrapFirstName(userName);

  if (!firstName) {
    return BOOTSTRAP_PROMPT_BASE;
  }

  return [
    BOOTSTRAP_PROMPT_BASE,
    `O primeiro nome do usuario e ${JSON.stringify(
      firstName
    )}. Inclua esse nome na saudacao inicial.`,
  ].join(" ");
}

export async function POST(request: Request) {
  const authResult = await requireUser({
    request,
    routeGroup: "teller-agent",
  });

  if ("error" in authResult) {
    return authResult.error;
  }

  const { user, channel } = authResult;
  const memoryScope = buildMemoryScope(user.id);
  const requestContext = buildRequestContext({
    userId: user.id,
    clerkUserId: user.clerkId,
    authChannel: channel,
  });
  const agent = mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId);

  if (!agent) {
    return NextResponse.json(
      {
        success: false,
        error: "Não consegui iniciar a conversa com a Teller agora.",
      },
      { status: 500 }
    );
  }

  try {
    const requestBody = await request.json().catch(() => ({}));
    const params = bootstrapParamsSchema.safeParse(requestBody);

    if (!params.success) {
      return NextResponse.json(
        {
          success: false,
          error: "A conversa da Teller não foi encontrada.",
        },
        { status: 400 }
      );
    }

    const memory = (await agent.getMemory({
      requestContext,
    })) as TellerAgentMemory | undefined;

    if (!memory) {
      throw new Error("Mastra memory is not configured");
    }

    const thread = await validateUserThread({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    if (!thread) {
      return NextResponse.json(
        {
          success: false,
          error: "A conversa da Teller não foi encontrada.",
        },
        { status: 403 }
      );
    }

    // Recall #1 keeps bootstrap side-effect free when hydration already found history.
    const recalledMessages = await recallThreadMessages({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    if (recalledMessages.length > 0) {
      logBootstrapEvent("bootstrap_skipped_existing_history", {
        route: "teller-agent/bootstrap",
        userId: user.id,
        threadId: params.data.threadId,
        reason: "recall_before_generate",
      });

      return NextResponse.json(toUiMessages(recalledMessages));
    }

    const generatedGreeting = await agent.generate(
      buildBootstrapPrompt(user.name),
      {
        requestContext,
        toolChoice: "none",
        providerOptions: TELLER_AGENT_BOOTSTRAP_PROVIDER_OPTIONS,
        memory: {
          thread: params.data.threadId,
          resource: memoryScope.resource,
          options: {
            lastMessages: false,
            readOnly: true,
          },
        },
      }
    );
    const greetingText = generatedGreeting.text.trim();

    if (!greetingText) {
      throw new Error("Bootstrap greeting returned empty text");
    }

    // Recall #2 reconciles another bootstrap request that won while this one generated.
    const latestMessages = await recallThreadMessages({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    if (latestMessages.length > 0) {
      logBootstrapEvent("bootstrap_race_reconciled", {
        route: "teller-agent/bootstrap",
        userId: user.id,
        threadId: params.data.threadId,
        reason: "recall_before_persist",
      });

      return NextResponse.json(toUiMessages(latestMessages));
    }

    const bootstrapMessage = createBootstrapAssistantMessage({
      id: createBootstrapMessageId(params.data.threadId),
      text: greetingText,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    await memory.saveMessages({
      messages: [bootstrapMessage],
    });

    // Recall #3 returns the durable storage result after deterministic-id upsert.
    const persistedMessages = await recallThreadMessages({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });
    const persistedBootstrapMessage = persistedMessages.find(
      message => message.id === bootstrapMessage.id
    );

    if (!persistedBootstrapMessage) {
      logBootstrapEvent("bootstrap_duplicate_unresolved", {
        route: "teller-agent/bootstrap",
        userId: user.id,
        threadId: params.data.threadId,
        messageId: bootstrapMessage.id,
        recalledMessageCount: persistedMessages.length,
      });

      throw new Error("Bootstrap message was not recalled after save");
    }

    const bootstrapTextChanged =
      getBootstrapContentText(persistedBootstrapMessage.content) !==
      getBootstrapContentText(bootstrapMessage.content);

    logBootstrapEvent(
      bootstrapTextChanged ? "bootstrap_race_reconciled" : "bootstrap_created",
      {
        route: "teller-agent/bootstrap",
        userId: user.id,
        threadId: params.data.threadId,
        messageCount: persistedMessages.length,
        reason: bootstrapTextChanged
          ? "recall_after_persist_content_changed"
          : "recall_after_persist_created",
      }
    );

    return NextResponse.json(toUiMessages(persistedMessages));
  } catch (error) {
    logBootstrapEvent("bootstrap_failed", {
      route: "teller-agent/bootstrap",
      userId: user.id,
      errorName:
        error instanceof Error ? error.name : "unknown_bootstrap_failure",
      failureCode: "route_bootstrap_failure",
    });

    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent/bootstrap",
      functionName: "POST",
      userId: user.id,
      sentry: {
        tags: {
          "auth.channel": channel,
          "api.failure_code": "route_bootstrap_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui iniciar a conversa com a Teller agora.",
      },
      { status: 500 }
    );
  }
}
