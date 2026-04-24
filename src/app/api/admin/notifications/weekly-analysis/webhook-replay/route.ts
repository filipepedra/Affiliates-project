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

const MAX_REPLAY_PAYLOAD_BYTES = 512 * 1024;

function isNonProductionReplayAllowed(): boolean {
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  const nodeEnv = process.env.NODE_ENV?.trim().toLowerCase();

  if (vercelEnv === "production") {
    return false;
  }

  if (vercelEnv === "development" || vercelEnv === "preview") {
    return true;
  }

  if (nodeEnv === "development" || nodeEnv === "test") {
    return true;
  }

  return false;
}

export async function POST(request: Request) {
  const correlationId = randomUUID();

  if (!isNonProductionReplayAllowed()) {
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
    const rawBody = await request.text();
    const payloadByteLength = Buffer.byteLength(rawBody, "utf8");
    if (payloadByteLength > MAX_REPLAY_PAYLOAD_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: "Webhook replay payload exceeds max allowed size.",
          correlationId,
        },
        { status: 413 }
      );
    }

    const payload = JSON.parse(rawBody) as WhatsAppMetaWebhookPayload;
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
