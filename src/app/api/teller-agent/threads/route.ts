import { NextResponse } from "next/server";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import {
  buildMemoryScope,
  buildRequestContext,
  createUserThread,
  listUserThreads,
  serializeThread,
  type TellerAgentMemory,
} from "@/lib/teller-agent/runtime";
import { mastra } from "@/mastra";

async function getThreadMemory(request: Request) {
  const authResult = await requireUser({
    request,
    routeGroup: "teller-agent",
  });

  if ("error" in authResult) {
    return authResult;
  }

  const { user, channel } = authResult;
  const agent = mastra.getAgentById(TELLER_AGENT_ANALYTICS.agentId);

  if (!agent) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: "Não consegui carregar o Teller Agent agora.",
        },
        { status: 500 }
      ),
    };
  }

  const requestContext = buildRequestContext({
    userId: user.id,
    clerkUserId: user.clerkId,
    authChannel: channel,
  });
  const memory = (await agent.getMemory({
    requestContext,
  })) as TellerAgentMemory | undefined;

  if (!memory) {
    throw new Error("Mastra memory is not configured");
  }

  return { user, channel, memory };
}

export async function GET(request: Request) {
  try {
    const result = await getThreadMemory(request);

    if ("error" in result) {
      return result.error;
    }

    const memoryScope = buildMemoryScope(result.user.id);
    const threads = await listUserThreads({
      memory: result.memory,
      resourceId: memoryScope.resource,
    });

    return NextResponse.json({
      threads: threads.map(serializeThread),
    });
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent/threads",
      functionName: "GET",
      sentry: {
        tags: {
          "api.failure_code": "route_threads_list_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui carregar o histórico da Teller agora.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const result = await getThreadMemory(request);

    if ("error" in result) {
      return result.error;
    }

    const memoryScope = buildMemoryScope(result.user.id);
    const thread = await createUserThread({
      memory: result.memory,
      userId: result.user.id,
      resourceId: memoryScope.resource,
      origin: "manual",
    });

    return NextResponse.json({ thread: serializeThread(thread) });
  } catch (error) {
    void captureServerException(error, {
      source: "api-route",
      feature: "teller-agent",
      route: "teller-agent/threads",
      functionName: "POST",
      sentry: {
        tags: {
          "api.failure_code": "route_threads_create_failure",
          "mastra.agent_id": TELLER_AGENT_ANALYTICS.agentId,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui criar uma nova conversa da Teller agora.",
      },
      { status: 500 }
    );
  }
}
