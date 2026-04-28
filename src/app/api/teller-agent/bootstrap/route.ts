import { NextResponse } from "next/server";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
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
    | "attempt"
    | "skip_existing_history"
    | "persisted_initial_message"
    | "failed",
  metadata: Record<string, unknown>
) {
  const payload = {
    ...metadata,
    event,
  };

  if (event === "failed") {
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

    logBootstrapEvent("attempt", {
      route: "teller-agent/bootstrap",
      userId: user.id,
      threadId: params.data.threadId,
    });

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

    const recalledMessages = await recallThreadMessages({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    if (recalledMessages.length > 0) {
      logBootstrapEvent("skip_existing_history", {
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

    const latestMessages = await recallThreadMessages({
      memory,
      threadId: params.data.threadId,
      resourceId: memoryScope.resource,
    });

    if (latestMessages.length > 0) {
      logBootstrapEvent("skip_existing_history", {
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

    // Concurrent bootstrap idempotency depends on storage treating duplicate
    // deterministic message ids as a no-op for the already-persisted greeting.
    await memory.saveMessages({
      messages: [bootstrapMessage],
    });

    logBootstrapEvent("persisted_initial_message", {
      route: "teller-agent/bootstrap",
      userId: user.id,
      threadId: params.data.threadId,
      messageCount: 1,
    });

    return NextResponse.json(toUiMessages([bootstrapMessage]));
  } catch (error) {
    logBootstrapEvent("failed", {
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
