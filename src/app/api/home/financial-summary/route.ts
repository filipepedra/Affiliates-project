import { NextRequest, NextResponse } from "next/server";
import { buildJsonAuthErrorResponse, requireUser } from "@/lib/auth-helpers";
import { captureServerException } from "@/lib/telemetry/server-exception";
import { prisma } from "@/lib/prisma";
import { getHomeFinancialSummary } from "@/lib/home-financial-summary";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
};

export async function GET(request: NextRequest) {
  let userId: string | undefined;
  let monthStartDay = 1;
  let currentPeriod:
    | {
        start: Date;
        end: Date;
        label: string;
        key: string;
      }
    | undefined;
  let hasMonthStartDay = false;

  try {
    const authResult = await requireUser({
      request,
      routeGroup: "home",
    });

    if ("error" in authResult) {
      return buildJsonAuthErrorResponse(authResult.error, {
        includeSuccessFlag: true,
        unauthorizedMessage: "Usuário não autenticado",
        userNotFoundMessage: "Usuário não encontrado no banco de dados",
        serverErrorMessage: "Erro de autenticação",
      });
    }

    userId = authResult.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { monthStartDay: true },
    });

    hasMonthStartDay =
      user?.monthStartDay !== null && user?.monthStartDay !== undefined;
    monthStartDay = user?.monthStartDay ?? 1;
    currentPeriod = getCustomMonthPeriods(1, monthStartDay).at(-1);

    const summary = await getHomeFinancialSummary({
      userId,
      monthStartDay,
      currentPeriod,
    });

    return NextResponse.json(summary, {
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    await captureServerException(error, {
      distinctId: userId,
      userId,
      source: "api-route",
      feature: "home-financial-summary",
      route: "/api/home/financial-summary",
      sentry: {
        tags: {
          action: "home_financial_summary",
        },
        extra: {
          periodStart: currentPeriod?.start.toISOString(),
          periodEnd: currentPeriod?.end.toISOString(),
          hasMonthStartDay,
          aggregationBranch: "home-financial-summary",
        },
      },
    });

    console.error("Error fetching home financial summary:", error);

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      {
        status: 500,
        headers: NO_STORE_HEADERS,
      }
    );
  }
}
