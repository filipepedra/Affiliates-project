import { handleChatStream } from "@mastra/ai-sdk";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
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

export const maxDuration = 300;

const TELLER_AGENT_MAX_STEPS = 10;
const PRIVATE_DATA_ACTIVE_TOOLS = ["get_user_data"] as const;
const PUBLIC_WEB_ACTIVE_TOOLS = [
  "firecrawl_search",
  "firecrawl_scrape",
] as const;
const STRUCTURED_EXTRACTION_ACTIVE_TOOLS = [
  ...PUBLIC_WEB_ACTIVE_TOOLS,
  "firecrawl_extract",
] as const;
const DEEP_RESEARCH_TRIGGER_PATTERN =
  /\b((pesquisa|busca)\s+(profunda|ampla|complexa)|pesquise\s+(profundamente|em\s+varias\s+fontes|em\s+várias\s+fontes)|busque\s+(profundamente|em\s+varias\s+fontes|em\s+várias\s+fontes)|multiplas\s+fontes|múltiplas\s+fontes|investigue|investigacao|investigação|levantamento)\b/i;
const STRUCTURED_EXTRACTION_TRIGGER_PATTERN =
  /\b(extraia|extrair|estruturad[ao]s?|schema|json|tabela|campo especifico|campo específico)\b/i;
const PUBLIC_WEB_TRIGGER_PATTERN =
  /\b(web|internet|site|fonte|fontes|not[ií]cia|noticias|notícias|atual|hoje|agora|selic|c[aâ]mbio|d[oó]lar|pesquise|busque|busca|pesquisa|compare|comparar)\b/i;
const PRIVATE_DATA_TRIGGER_PATTERN =
  /\b(meu|minha|meus|minhas|perfil|saldo|saldos|transa[cç][aã]o|transa[cç][oõ]es|gasto|gastos|conta|contas|cart[aã]o|cart[oõ]es|fatura|faturas|limite|limites|pix|consentimento|open finance)\b/i;

const TELLER_AGENT_PROVIDER_OPTIONS = {
  anthropic: {
    thinking: { type: "adaptive" },
    effort: "max",
  },
};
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

function getMessageText(message: UIMessage) {
  const maybeMessage = message as UIMessage & {
    content?: unknown;
    parts?: Array<{ type?: string; text?: unknown }>;
  };

  if (typeof maybeMessage.content === "string") {
    return maybeMessage.content;
  }

  return (
    maybeMessage.parts
      ?.flatMap(part =>
        part.type === "text" && typeof part.text === "string" ? [part.text] : []
      )
      .join(" ") ?? ""
  );
}

function getLatestUserMessages(messages: UIMessage[]) {
  const latestUserMessage = [...messages]
    .reverse()
    .find(message => message.role === "user");

  return latestUserMessage ? [latestUserMessage] : [];
}

function resolveActiveTools(messages: UIMessage[]) {
  const recentUserText = messages
    .filter(message => message.role === "user")
    .slice(-3)
    .map(getMessageText)
    .join(" ");
  const hasPrivateDataIntent =
    PRIVATE_DATA_TRIGGER_PATTERN.test(recentUserText);
  const hasPublicWebIntent = PUBLIC_WEB_TRIGGER_PATTERN.test(recentUserText);

  if (hasPrivateDataIntent) {
    return [...PRIVATE_DATA_ACTIVE_TOOLS];
  }

  if (
    DEEP_RESEARCH_TRIGGER_PATTERN.test(recentUserText) ||
    STRUCTURED_EXTRACTION_TRIGGER_PATTERN.test(recentUserText)
  ) {
    return [...STRUCTURED_EXTRACTION_ACTIVE_TOOLS];
  }

  if (hasPublicWebIntent) {
    return [...PUBLIC_WEB_ACTIVE_TOOLS];
  }

  return [...PRIVATE_DATA_ACTIVE_TOOLS];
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

    const stream = await handleChatStream<UIMessage>({
      mastra,
      agentId: TELLER_AGENT_ANALYTICS.agentId,
      version: AI_SDK_MESSAGE_VERSION,
      sendReasoning: true,
      params: {
        messages: latestMessages,
        maxSteps: TELLER_AGENT_MAX_STEPS,
        activeTools: resolveActiveTools(params.messages),
        requestContext,
        memory: {
          thread: params.threadId,
          resource: memoryScope.resource,
        },
        providerOptions: TELLER_AGENT_PROVIDER_OPTIONS,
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
