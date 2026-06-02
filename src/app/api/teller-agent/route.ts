import { handleChatStream } from "@mastra/ai-sdk";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import { FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS } from "@/lib/teller-agent/firecrawl-observability";
import { TELLER_AGENT_PROVIDER_OPTIONS } from "@/lib/teller-agent/provider-options";
import {
  AI_SDK_MESSAGE_VERSION,
  buildMemoryScope,
  buildRequestContext,
  recallThreadMessages,
  toUiMessages,
  type TellerAgentMemory,
  updateThreadLastUserMessageAt,
  validateUserThread,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";
import { FIRECRAWL_TOOL_NAMES } from "@/mastra/tools/web-search";

export const maxDuration = 300;

const TELLER_AGENT_MAX_STEPS = 20;
const TELLER_AGENT_MAX_BUILD_CHART_FAILURES = 2;
const TELLER_AGENT_STREAM_WINDOW_MS = maxDuration * 1000;
const TELLER_AGENT_TOOLS_WITHOUT_BUILD_CHART = [
  "get_user_data",
  ...FIRECRAWL_TOOL_NAMES,
];
const emptyChatParamsSchema = z.object({
  messages: z.array(z.custom<UIMessage>()).default([]),
  threadId: z.string().min(1).optional(),
});

function parseChatParams(body: unknown) {
  const parsed = emptyChatParamsSchema.safeParse(body);

  if (!parsed.success) {
    return null;
  }

  return parsed.data;
}

function getLatestUserMessages(messages: UIMessage[]) {
  const latestUserMessage = [...messages]
    .reverse()
    .find(message => message.role === "user");

  return latestUserMessage ? [latestUserMessage] : [];
}

type MastraToolResultLike = {
  payload?: {
    toolName?: unknown;
    result?: unknown;
    isError?: unknown;
  };
};

function getBuildChartToolResult(toolResult: unknown) {
  const payload = (toolResult as MastraToolResultLike | undefined)?.payload;

  if (!payload || payload.toolName !== "build_chart") {
    return null;
  }

  return payload;
}

function isToolResultError(result: unknown) {
  if (!result || typeof result !== "object") {
    return false;
  }

  return (result as { error?: unknown }).error === true;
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
  const requestContext = buildRequestContext({
    userId: user.id,
    clerkUserId: user.clerkId,
    authChannel: channel,
  });

  try {
    const requestBody = await request.json().catch(() => null);
    const params = parseChatParams(requestBody);
    const memoryScope = buildMemoryScope(user.id);
    const latestMessage = params?.messages.at(-1);
    const hasLatestUserMessage = latestMessage?.role === "user";
    const agent = mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId);

    if (!params) {
      return NextResponse.json(
        {
          success: false,
          error: "Não consegui entender a mensagem enviada para a Teller.",
        },
        { status: 400 }
      );
    }

    if (!params.threadId) {
      return NextResponse.json(
        {
          success: false,
          error: "A conversa da Teller não foi encontrada.",
        },
        { status: 400 }
      );
    }

    if (!agent) {
      return NextResponse.json(
        {
          success: false,
          error: "Não consegui carregar o Teller Agent agora.",
        },
        { status: 500 }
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
      threadId: params.threadId,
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

    if (hasLatestUserMessage) {
      try {
        await updateThreadLastUserMessageAt({
          memory,
          threadId: params.threadId,
          resourceId: memoryScope.resource,
        });
      } catch (error) {
        void captureServerException(error, {
          source: "api-route",
          feature: "teller-agent",
          route: "teller-agent",
          functionName: "updateThreadLastUserMessageAt",
          userId: user.id,
          sentry: {
            tags: {
              "auth.channel": channel,
              "api.failure_code": "thread_last_user_message_update_failure",
              "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
            },
          },
        });
      }
    }

    const latestMessages = getLatestUserMessages(params.messages);
    let hasCompletedBuildChartThisTurn = false;
    let buildChartFailureCountThisTurn = 0;
    requestContext.set("threadId", params.threadId);
    requestContext.set(
      FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.startedAtMs,
      Date.now()
    );
    requestContext.set(
      FIRECRAWL_TURN_OBSERVABILITY_CONTEXT_KEYS.streamWindowMs,
      TELLER_AGENT_STREAM_WINDOW_MS
    );

    const stream = await handleChatStream<UIMessage>({
      mastra,
      agentId: TELLER_AGENT_ANALYTICS.agentId,
      version: AI_SDK_MESSAGE_VERSION,
      params: {
        messages: latestMessages,
        maxSteps: TELLER_AGENT_MAX_STEPS,
        requestContext,
        memory: {
          thread: params.threadId,
          resource: memoryScope.resource,
        },
        providerOptions: TELLER_AGENT_PROVIDER_OPTIONS,
        prepareStep: () => {
          if (
            hasCompletedBuildChartThisTurn ||
            buildChartFailureCountThisTurn >=
              TELLER_AGENT_MAX_BUILD_CHART_FAILURES
          ) {
            return {
              activeTools: TELLER_AGENT_TOOLS_WITHOUT_BUILD_CHART,
            };
          }

          return undefined;
        },
        onStepFinish: event => {
          for (const toolResult of event.toolResults ?? []) {
            const buildChartToolResult = getBuildChartToolResult(toolResult);

            if (!buildChartToolResult) {
              continue;
            }

            if (
              buildChartToolResult.isError === true ||
              isToolResultError(buildChartToolResult.result)
            ) {
              buildChartFailureCountThisTurn += 1;
              continue;
            }

            hasCompletedBuildChartThisTurn = true;
          }
        },
      },
      onError: error => {
        void captureServerException(error, {
          source: "api-route",
          feature: "teller-agent",
          route: "teller-agent",
          functionName: "POST.stream",
          userId: user.id,
          sentry: {
            tags: {
              "auth.channel": channel,
              "api.failure_code": "route_post_stream_failure",
              "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
            },
          },
        });

        return "Não consegui processar a conversa do Teller Agent agora.";
      },
    });

    return createUIMessageStreamResponse({ stream });
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent",
      functionName: "POST",
      userId: user.id,
      sentry: {
        tags: {
          "auth.channel": channel,
          "api.failure_code": "route_post_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui processar a conversa do Teller Agent agora.",
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const authResult = await requireUser({
    request,
    routeGroup: "teller-agent",
  });

  if ("error" in authResult) {
    return authResult.error;
  }

  const { user, channel } = authResult;
  const agent = mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId);
  const memoryScope = buildMemoryScope(user.id);
  const requestContext = buildRequestContext({
    userId: user.id,
    clerkUserId: user.clerkId,
    authChannel: channel,
  });

  if (!agent) {
    return NextResponse.json(
      {
        success: false,
        error: "Não consegui carregar o Teller Agent agora.",
      },
      { status: 500 }
    );
  }

  try {
    const threadId = new URL(request.url).searchParams.get("threadId");

    if (!threadId) {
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
      threadId,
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

    const messages = await recallThreadMessages({
      memory,
      threadId,
      resourceId: memoryScope.resource,
    });

    return NextResponse.json(toUiMessages(messages));
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent",
      functionName: "GET",
      userId: user.id,
      sentry: {
        tags: {
          "auth.channel": channel,
          "api.failure_code": "route_get_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui carregar o Teller Agent agora.",
      },
      { status: 500 }
    );
  }
}
