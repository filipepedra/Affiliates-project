import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import {
  classifyWebhookFailureClass,
  ingestWeeklyAnalysisInteractionPayload,
  type WhatsAppMetaWebhookPayload,
} from "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest";

function getVerifyToken(): string {
  const value = process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!value) {
    throw new Error("WHATSAPP_META_WEBHOOK_VERIFY_TOKEN is missing.");
  }

  return value;
}

function getAppSecret(): string {
  const value = process.env.WHATSAPP_META_APP_SECRET?.trim();
  if (!value) {
    throw new Error("WHATSAPP_META_APP_SECRET is missing.");
  }

  return value;
}

function verifyMetaWebhookSignature(
  rawBody: string,
  headerValue: string | null
) {
  const secret = getAppSecret();

  if (!headerValue?.trim()) {
    throw new Error("Missing X-Hub-Signature-256 header.");
  }

  const expected = `sha256=${createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")}`;
  const provided = headerValue.trim();
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    throw new Error("Invalid Meta webhook signature.");
  }
}

function isSignatureVerificationError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error);
  return /signature|verify/.test(message);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const verifyToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && verifyToken === getVerifyToken() && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const correlationId = randomUUID();

  try {
    const rawBody = await request.text();
    verifyMetaWebhookSignature(
      rawBody,
      request.headers.get("x-hub-signature-256")
    );

    const payload = JSON.parse(rawBody) as WhatsAppMetaWebhookPayload;
    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload,
      correlationId,
      ingestMode: "webhook_meta",
    });

    return NextResponse.json(response);
  } catch (error) {
    const failureClass = classifyWebhookFailureClass(error);
    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: "webhook_context_resolution",
        failure_class: failureClass,
      },
      extra: {
        correlationId,
      },
    });

    const responseStatus = isSignatureVerificationError(error) ? 401 : 500;

    return NextResponse.json(
      {
        success: false,
        error:
          responseStatus === 401
            ? "Webhook signature verification failed."
            : "Webhook processing failed.",
        correlationId,
      },
      { status: responseStatus }
    );
  }
}
