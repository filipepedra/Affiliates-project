import { NextResponse } from "next/server";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import {
  buildMemoryScope,
  buildRequestContext,
  selectUserThread,
  serializeThread,
  type TellerAgentMemory,
  validateUserThread,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> | { threadId: string } }
) {
  const routeParams = await params;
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
  const agent = mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId);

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
    const memory = (await agent.getMemory({
      requestContext,
    })) as TellerAgentMemory | undefined;

    if (!memory) {
      throw new Error("Mastra memory is not configured");
    }

    const memoryScope = buildMemoryScope(user.id);
    const thread = await validateUserThread({
      memory,
      threadId: routeParams.threadId,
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

    const selectedThread = await selectUserThread({
      memory,
      userId: user.id,
      resourceId: memoryScope.resource,
      thread,
    });

    return NextResponse.json({ thread: serializeThread(selectedThread) });
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent/threads/select",
      functionName: "POST",
      userId: user.id,
      sentry: {
        tags: {
          "auth.channel": channel,
          "api.failure_code": "route_thread_select_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    console.error("[teller-agent][threads]", {
      event: "failed",
      route: "select",
      userId: user.id,
      threadId: routeParams.threadId,
      errorName: error instanceof Error ? error.name : "unknown_error",
      failureCode: "route_thread_select_failure",
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui selecionar essa conversa da Teller agora.",
      },
      { status: 500 }
    );
  }
}
