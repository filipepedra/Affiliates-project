import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/utils";
import { getAdminTellerAgentConversationDetail } from "@/lib/admin/teller-agent-conversations";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const dynamic = "force-dynamic";

const routeParamsSchema = z.object({
  threadId: z.string().min(1).max(256),
});

export async function GET(
  _request: NextRequest,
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

  const { threadId } = parsedParams.data;

  try {
    const conversation = await getAdminTellerAgentConversationDetail(threadId);

    if (!conversation) {
      return NextResponse.json(
        {
          success: false,
          error: "Conversa da Teller não encontrada.",
        },
        { status: 404 }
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
