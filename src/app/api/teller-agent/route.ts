import { RequestContext } from "@mastra/core/request-context";
import { handleChatStream } from "@mastra/ai-sdk";
import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import { createUIMessageStreamResponse } from "ai";
import { NextResponse } from "next/server";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import { mastra } from "@/mastra";

function buildMemoryScope(userId: string) {
  return {
    thread: `teller-agent:${userId}`,
    resource: `teller-agent-chat:${userId}`,
  };
}

function buildRequestContext(params: {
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
    const params = await request.json();
    const stream = await handleChatStream({
      mastra,
      agentId: TELLER_AGENT_ANALYTICS.agentId,
      version: "v6",
      params: {
        ...params,
        requestContext,
        memory: {
          ...params.memory,
          ...buildMemoryScope(user.id),
        },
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
        error: "Nao consegui processar a conversa do Teller Agent agora.",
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
  const memory = await mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId).getMemory();
  let response = null;

  try {
    response = await memory?.recall({
      threadId: buildMemoryScope(user.id).thread,
      resourceId: buildMemoryScope(user.id).resource,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("No previous")) {
      response = null;
    } else {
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
    }
  }

  const uiMessages = toAISdkMessages(response?.messages || [], {
    version: "v6",
  });

  return NextResponse.json(uiMessages);
}
