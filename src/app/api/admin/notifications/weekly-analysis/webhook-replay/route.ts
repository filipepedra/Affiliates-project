import { randomUUID } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/utils";
import {
  classifyWebhookFailureClass,
  ingestWeeklyAnalysisInteractionPayload,
  type WhatsAppMetaWebhookPayload,
} from "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const correlationId = randomUUID();

  if (process.env.VERCEL_ENV === "production") {
    return NextResponse.json(
      {
        success: false,
        error:
          "Webhook replay local indisponivel em producao. Use o webhook oficial da Meta.",
        correlationId,
      },
      { status: 403 }
    );
  }

  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  try {
    const payload = (await request.json()) as WhatsAppMetaWebhookPayload;
    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload,
      correlationId,
      ingestMode: "replay_local",
    });

    return NextResponse.json(response);
  } catch (error) {
    const failureClass = classifyWebhookFailureClass(error);

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook_replay",
        failure_class: failureClass,
      },
      extra: {
        correlationId,
        ingestMode: "replay_local",
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Webhook replay processing failed.",
        correlationId,
      },
      { status: 500 }
    );
  }
}
