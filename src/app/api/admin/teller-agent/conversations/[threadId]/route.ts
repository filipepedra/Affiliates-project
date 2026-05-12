import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/utils";
import {
  ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT,
  ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT,
  getAdminTellerAgentConversationDetail,
  recordAdminTellerAgentConversationAccessAudit,
} from "@/lib/admin/teller-agent-conversations";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const dynamic = "force-dynamic";

const routeParamsSchema = z.object({
  threadId: z.string().min(1).max(256),
});

const searchParamsSchema = z.object({
  beforeMessageId: z.string().min(1).max(256).optional(),
  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT)
    .default(ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT),
});

function getClientIpAddress(request: NextRequest) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0];
  return forwardedFor?.trim() || request.headers.get("x-real-ip");
}

function getRequestId(request: NextRequest) {
  return (
    request.headers.get("x-request-id") ?? request.headers.get("x-vercel-id")
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ threadId: string }> | { threadId: string } }
): Promise<NextResponse> {
  const adminResult = await requireAdmin();

  if ("error" in adminResult) {
    return (
      adminResult.error ?? new NextResponse("Não autorizado", { status: 401 })
    );
  }

  const parsedParams = routeParamsSchema.safeParse(await params);

  if (!parsedParams.success) {
    return NextResponse.json(
      {
        success: false,
        error: "Conversa da Teller não encontrada.",
      },
      { status: 404 }
    );
  }

  const parsedSearchParams = searchParamsSchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries())
  );

  if (!parsedSearchParams.success) {
    return NextResponse.json(
      {
        success: false,
        error: "Parâmetros de paginação inválidos.",
      },
      { status: 400 }
    );
  }

  const { threadId } = parsedParams.data;
  const { beforeMessageId, limit } = parsedSearchParams.data;

  try {
    const conversation = await getAdminTellerAgentConversationDetail(threadId, {
      beforeMessageId,
      limit,
    });

    if (!conversation) {
      return NextResponse.json(
        {
          success: false,
          error: "Conversa da Teller não encontrada.",
        },
        { status: 404 }
      );
    }

    try {
      // Fail closed: admins should not view privileged conversation details when
      // the immutable access-audit row cannot be persisted for repudiation review.
      await recordAdminTellerAgentConversationAccessAudit({
        adminUserId: adminResult.admin.id,
        targetUserId: conversation.userId,
        threadId: conversation.threadId,
        beforeMessageId,
        messageLimit: conversation.pagination.limit,
        returnedMessageCount: conversation.messages.length,
        hasMore: conversation.pagination.hasMore,
        ipAddress: getClientIpAddress(request),
        userAgent: request.headers.get("user-agent"),
        requestId: getRequestId(request),
      });
    } catch (auditError) {
      console.error("Error recording admin Teller Agent audit row", {
        adminUserId: adminResult.admin.id,
        threadId,
      });

      void captureServerException(auditError, {
        source: "api-route",
        feature: "admin-teller-agent-conversations",
        route: "admin/teller-agent/conversations/[threadId]",
        functionName: "GET",
        userId: adminResult.admin.id,
        sentry: {
          tags: {
            "api.failure_code": "admin_teller_agent_conversation_audit_failure",
          },
          extra: { threadId },
        },
      });

      return NextResponse.json(
        {
          success: false,
          error: "Não consegui carregar a conversa da Teller agora.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data: conversation });
  } catch (error) {
    console.error("Error loading admin Teller Agent conversation detail", {
      adminUserId: adminResult.admin.id,
      threadId,
    });

    void captureServerException(error, {
      source: "api-route",
      feature: "admin-teller-agent-conversations",
      route: "admin/teller-agent/conversations/[threadId]",
      functionName: "GET",
      userId: adminResult.admin.id,
      sentry: {
        tags: {
          "api.failure_code": "admin_teller_agent_conversation_detail_failure",
        },
        extra: { threadId },
      },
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
