import { NextResponse } from "next/server";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import {
  buildMemoryScope,
  buildRequestContext,
  recallThreadMessages,
  resolveActiveThread,
  serializeThread,
  toUiMessages,
  type TellerAgentMemory,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";

const resolveParamsSchema = z.object({
  entrypoint: z.literal("drawer"),
});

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
    const body = await request.json().catch(() => ({}));
    const parsed = resolveParamsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "A origem da conversa da Teller não foi reconhecida.",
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

    const memoryScope = buildMemoryScope(user.id);
    const result = await resolveActiveThread({
      memory,
      userId: user.id,
      resourceId: memoryScope.resource,
      entrypoint: parsed.data.entrypoint,
    });

    const messages = result.thread
      ? await recallThreadMessages({
          memory,
          threadId: result.thread.id,
          resourceId: memoryScope.resource,
        })
      : [];

    return NextResponse.json({
      thread: result.thread ? serializeThread(result.thread) : null,
      messages: toUiMessages(messages),
      created: result.created,
    });
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent/threads/resolve",
      functionName: "POST",
      userId: user.id,
      sentry: {
        tags: {
          "auth.channel": channel,
          "api.failure_code": "route_thread_resolve_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    console.error("[teller-agent][threads]", {
      event: "failed",
      route: "resolve",
      userId: user.id,
      errorName: error instanceof Error ? error.name : "unknown_error",
      failureCode: "route_thread_resolve_failure",
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui carregar a conversa da Teller agora.",
      },
      { status: 500 }
    );
  }
}
