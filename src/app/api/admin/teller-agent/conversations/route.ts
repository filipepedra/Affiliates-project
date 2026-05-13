import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/utils";
import { listAdminTellerAgentConversations } from "@/lib/admin/teller-agent-conversations";
import {
  ADMIN_TELLER_AGENT_PERIOD_DAYS,
  type AdminTellerAgentPeriodDays,
} from "@/lib/admin/teller-agent-conversations.types";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const dynamic = "force-dynamic";

const MAX_FILTER_LENGTH = 256;
const MAX_PAGE = 1_000;

const querySchema = z.object({
  page: z.coerce.number().int().positive().max(MAX_PAGE).default(1),
  periodDays: z.coerce
    .number()
    .refine(
      value =>
        ADMIN_TELLER_AGENT_PERIOD_DAYS.includes(
          value as AdminTellerAgentPeriodDays
        ),
      "periodDays inválido"
    )
    .default(90),
  search: z.string().max(MAX_FILTER_LENGTH).optional().default(""),
  userId: z.string().max(MAX_FILTER_LENGTH).optional().default(""),
  threadId: z.string().max(MAX_FILTER_LENGTH).optional().default(""),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const adminResult = await requireAdmin();

  if ("error" in adminResult) {
    return (
      adminResult.error ?? new NextResponse("Não autorizado", { status: 401 })
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    page: searchParams.get("page") ?? undefined,
    periodDays: searchParams.get("periodDays") ?? undefined,
    search: searchParams.get("search") ?? undefined,
    userId: searchParams.get("userId") ?? undefined,
    threadId: searchParams.get("threadId") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: "Filtros inválidos para listar conversas da Teller.",
      },
      { status: 400 }
    );
  }

  try {
    const data = await listAdminTellerAgentConversations({
      page: parsed.data.page,
      periodDays: parsed.data.periodDays as AdminTellerAgentPeriodDays,
      search: parsed.data.search,
      userId: parsed.data.userId,
      threadId: parsed.data.threadId,
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("Error loading admin Teller Agent conversations", {
      adminUserId: adminResult.admin.id,
      periodDays: parsed.data.periodDays,
      page: parsed.data.page,
    });

    void captureServerException(error, {
      source: "api-route",
      feature: "admin-teller-agent-conversations",
      route: "admin/teller-agent/conversations",
      functionName: "GET",
      userId: adminResult.admin.id,
      sentry: {
        tags: {
          "api.failure_code": "admin_teller_agent_conversations_list_failure",
        },
        extra: {
          periodDays: parsed.data.periodDays,
          page: parsed.data.page,
          hasSearch: Boolean(parsed.data.search),
          hasUserId: Boolean(parsed.data.userId),
          hasThreadId: Boolean(parsed.data.threadId),
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não consegui carregar as conversas da Teller agora.",
      },
      { status: 500 }
    );
  }
}
