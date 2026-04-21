import * as Sentry from "@sentry/nextjs";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hashNotificationRef,
  WEEKLY_DIGEST_STAGE,
} from "@/lib/notifications/observability";
import { runWeeklyAnalysisManualTestForUser } from "@/lib/notifications/control-plane/weekly-analysis-manual-trigger";
import {
  serializeManualWeeklyDigestTriggerResponse,
  type ManualWeeklyDigestTriggerResponse,
} from "@/lib/serializers/notification-manual-trigger";

export const dynamic = "force-dynamic";

type WeeklyAnalysisTestSuccessResponse = {
  success: true;
  data: {
    selection: {
      periodKey: string;
      hasMovement: boolean;
      startAt: string;
      endAt: string;
    };
    trigger: ManualWeeklyDigestTriggerResponse;
  };
};

function buildErrorResponse(status: number, message: string) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    {
      status,
    }
  );
}

export async function POST() {
  let clerkUserId: string | null = null;

  try {
    if (process.env.VERCEL_ENV !== "production") {
      return buildErrorResponse(403, "Disponivel apenas em producao.");
    }

    const session = await auth();
    clerkUserId = session.userId;

    if (!clerkUserId) {
      return buildErrorResponse(401, "Nao autorizado");
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId: clerkUserId,
      },
      select: {
        id: true,
      },
    });

    if (!user) {
      return buildErrorResponse(404, "Usuario nao encontrado");
    }

    const { runtime, selection } = await runWeeklyAnalysisManualTestForUser({
      userId: user.id,
    });

    const trigger = serializeManualWeeklyDigestTriggerResponse({
      request: {
        userId: user.id,
        mode: "live",
        canonicalPeriodKey: selection.periodKey,
        runtimePeriodKey: selection.periodKey,
        weekRef: selection.period.weekRef,
      },
      runtime,
    });

    const responseBody: WeeklyAnalysisTestSuccessResponse = {
      success: true,
      data: {
        selection: {
          periodKey: selection.periodKey,
          hasMovement: selection.hasMovement,
          startAt: selection.period.startAt,
          endAt: selection.period.endAt,
        },
        trigger,
      },
    };

    return NextResponse.json(responseBody);
  } catch (error) {
    console.error("weekly_analysis_manual_test_failed", {
      clerkUserRef: clerkUserId ? hashNotificationRef(clerkUserId) : null,
      stage: WEEKLY_DIGEST_STAGE.manualTrigger,
      error: error instanceof Error ? error.message : String(error),
    });

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "manual-trigger",
        stage: WEEKLY_DIGEST_STAGE.manualTrigger,
      },
      extra: {
        clerkUserRef: clerkUserId ? hashNotificationRef(clerkUserId) : null,
      },
    });

    return buildErrorResponse(500, "Falha ao disparar a analise semanal.");
  }
}
