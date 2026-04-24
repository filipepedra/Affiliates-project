import { NextResponse } from "next/server";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import {
  buildMemoryScope,
  buildRequestContext,
  createBootstrapAssistantMessage,
  createBootstrapMessageId,
  recallThreadMessages,
  toUiMessages,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";

const BOOTSTRAP_PROMPT = [
  "Inicie a conversa com uma saudacao breve em PT-BR.",
  "Seja acolhedor, curto e nao faca afirmacoes factuais sobre a vida financeira do usuario.",
  "Nao use ferramentas e nao invente dados.",
].join(" ");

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
        error: "Nao consegui iniciar a conversa com a Teller agora.",
      },
      { status: 500 }
    );
  }

  try {
    logBootstrapEvent("attempt", {
      route: "teller-agent/bootstrap",
      userId: user.id,
    });

    const memory = await agent.getMemory({ requestContext });
    const recalledMessages = await recallThreadMessages({
      memory,
      threadId: memoryScope.thread,
      resourceId: memoryScope.resource,
    });

    if (recalledMessages.length > 0) {
      logBootstrapEvent("skip_existing_history", {
        route: "teller-agent/bootstrap",
        userId: user.id,
        reason: "recall_before_generate",
      });

      return NextResponse.json(toUiMessages(recalledMessages));
    }

    const generatedGreeting = await agent.generate(BOOTSTRAP_PROMPT, {
      requestContext,
      toolChoice: "none",
      memory: {
        ...memoryScope,
        options: {
          lastMessages: false,
          readOnly: true,
        },
      },
    });
    const greetingText = generatedGreeting.text.trim();

    if (!greetingText) {
      throw new Error("Bootstrap greeting returned empty text");
    }

    const latestMessages = await recallThreadMessages({
      memory,
      threadId: memoryScope.thread,
      resourceId: memoryScope.resource,
    });

    if (latestMessages.length > 0) {
      logBootstrapEvent("skip_existing_history", {
        route: "teller-agent/bootstrap",
        userId: user.id,
        reason: "recall_before_persist",
      });

      return NextResponse.json(toUiMessages(latestMessages));
    }

    if (!memory) {
      throw new Error("Mastra memory is not configured");
    }

    const existingThread = await memory.getThreadById({
      threadId: memoryScope.thread,
    });

    if (!existingThread) {
      await memory.createThread({
        threadId: memoryScope.thread,
        resourceId: memoryScope.resource,
        title: "Teller Agent",
      });
    }

    await memory.saveMessages({
      messages: [
        createBootstrapAssistantMessage({
          id: createBootstrapMessageId(memoryScope.thread),
          text: greetingText,
          threadId: memoryScope.thread,
          resourceId: memoryScope.resource,
        }),
      ],
    });

    const persistedMessages = await recallThreadMessages({
      memory,
      threadId: memoryScope.thread,
      resourceId: memoryScope.resource,
    });

    logBootstrapEvent("persisted_initial_message", {
      route: "teller-agent/bootstrap",
      userId: user.id,
      messageCount: persistedMessages.length,
    });

    return NextResponse.json(toUiMessages(persistedMessages));
  } catch (error) {
    logBootstrapEvent("failed", {
      route: "teller-agent/bootstrap",
      userId: user.id,
      error:
        error instanceof Error ? error.message : "unknown_bootstrap_failure",
    });

    await captureServerException(error, {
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
        error: "Nao consegui iniciar a conversa com a Teller agora.",
      },
      { status: 500 }
    );
  }
}
