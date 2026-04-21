import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashNotificationRef } from "@/lib/notifications/observability";
import { runWeeklyAnalysisManualTestForUser } from "@/lib/notifications/control-plane/weekly-analysis-manual-trigger";
import {
  serializeManualWeeklyDigestTriggerResponse,
  type ManualWeeklyDigestTriggerResponse,
} from "@/lib/serializers/notification-manual-trigger";

export const dynamic = "force-dynamic";
const WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS = 60_000;
const weeklyAnalysisUserCooldownMap = new Map<string, number>();

type WeeklyAnalysisTestSuccessResponse = {
  success: true;
  correlationId: string;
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

type WeeklyAnalysisErrorCode =
  | "NOT_PRODUCTION"
  | "UNAUTHORIZED"
  | "USER_NOT_FOUND"
  | "RATE_LIMITED"
  | "MANUAL_TRIGGER_FAILED";

type WeeklyAnalysisTestErrorResponse = {
  success: false;
  error: string;
  errorCode: WeeklyAnalysisErrorCode;
  correlationId: string;
};

function buildErrorResponse(params: {
  status: number;
  message: string;
  errorCode: WeeklyAnalysisErrorCode;
  correlationId: string;
}) {
  const payload: WeeklyAnalysisTestErrorResponse = {
    success: false,
    error: params.message,
    errorCode: params.errorCode,
    correlationId: params.correlationId,
  };

  return NextResponse.json(payload, {
    status: params.status,
  });
}

function isWeeklyAnalysisRateLimited(userId: string): boolean {
  const now = Date.now();

  for (const [trackedUserId, lastRequestAt] of weeklyAnalysisUserCooldownMap) {
    if (now - lastRequestAt >= WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS) {
      weeklyAnalysisUserCooldownMap.delete(trackedUserId);
    }
  }

  const lastRequestAt = weeklyAnalysisUserCooldownMap.get(userId);
  if (
    typeof lastRequestAt === "number" &&
    now - lastRequestAt < WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS
  ) {
    return true;
  }

  weeklyAnalysisUserCooldownMap.set(userId, now);
  return false;
}

export async function POST() {
  const correlationId = randomUUID();
  let clerkUserId: string | null = null;

  try {
    if (process.env.VERCEL_ENV !== "production") {
      return buildErrorResponse({
        status: 403,
        message: "Disponivel apenas em producao.",
        errorCode: "NOT_PRODUCTION",
        correlationId,
      });
    }

    const session = await auth();
    clerkUserId = session.userId;

    if (!clerkUserId) {
      return buildErrorResponse({
        status: 401,
        message: "Nao autorizado",
        errorCode: "UNAUTHORIZED",
        correlationId,
      });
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
      return buildErrorResponse({
        status: 404,
        message: "Usuario nao encontrado",
        errorCode: "USER_NOT_FOUND",
        correlationId,
      });
    }

    if (isWeeklyAnalysisRateLimited(user.id)) {
      return buildErrorResponse({
        status: 429,
        message:
          "Aguarde 1 minuto antes de tentar novamente a analise semanal.",
        errorCode: "RATE_LIMITED",
        correlationId,
      });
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
      correlationId,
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
      stage: "manual-trigger",
      correlationId,
      errorCode: "MANUAL_TRIGGER_FAILED",
      error: error instanceof Error ? error.message : String(error),
    });

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "manual-trigger",
        stage: "manual-trigger",
      },
      extra: {
        clerkUserRef: clerkUserId ? hashNotificationRef(clerkUserId) : null,
        correlationId,
      },
    });

    return buildErrorResponse({
      status: 500,
      message: "Falha ao disparar a analise semanal.",
      errorCode: "MANUAL_TRIGGER_FAILED",
      correlationId,
    });
  }
}

export function __resetWeeklyAnalysisRateLimitStateForTests() {
  weeklyAnalysisUserCooldownMap.clear();
}
