import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import {
  classifyWebhookFailureClass,
  ingestWeeklyAnalysisInteractionPayload,
  isWebhookSignatureFailure,
  WebhookSignatureFailureError,
  type WhatsAppMetaWebhookPayload,
} from "@/lib/notifications/control-plane/weekly-analysis-interaction-ingest";

function getVerifyToken(): string {
  const value = process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!value) {
    throw new WebhookSignatureFailureError(
      "Cannot verify webhook subscription: WHATSAPP_META_WEBHOOK_VERIFY_TOKEN is not set.",
      "configuration_missing"
    );
  }

  return value;
}

function getAppSecret(): string {
  const value = process.env.WHATSAPP_META_APP_SECRET?.trim();
  if (!value) {
    throw new WebhookSignatureFailureError(
      "Cannot verify webhook signature: WHATSAPP_META_APP_SECRET is not set.",
      "configuration_missing"
    );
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

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const verifyToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  try {
    if (
      mode === "subscribe" &&
      verifyToken === getVerifyToken() &&
      challenge
    ) {
      return new Response(challenge, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }
  } catch (error) {
    if (error instanceof WebhookSignatureFailureError) {
      console.warn("whatsapp_meta_webhook_verify_token_missing", {
        failureClass: error.failureClass,
      });
      Sentry.captureException(error, {
        tags: {
          feature: "notifications-weekly-digest",
          component: "control-plane",
          stage: "webhook_subscription_verification",
          failure_class: error.failureClass,
        },
      });
    }
    return new Response("Forbidden", { status: 403 });
  }

  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const correlationId = randomUUID();
  const signatureHeader = request.headers.get("x-hub-signature-256");

  try {
    const rawBody = await request.text();
    console.info("whatsapp_meta_webhook_request_received", {
      correlationId,
      hasSignatureHeader: Boolean(signatureHeader?.trim()),
      payloadBytes: Buffer.byteLength(rawBody, "utf8"),
    });

    verifyMetaWebhookSignature(rawBody, signatureHeader);

    const payload = JSON.parse(rawBody) as WhatsAppMetaWebhookPayload;
    const response = await ingestWeeklyAnalysisInteractionPayload({
      payload,
      correlationId,
      ingestMode: "webhook_meta",
    });
    console.info("whatsapp_meta_webhook_ingest_completed", {
      correlationId,
      success: response.success,
      ignored: Boolean(response.ignored),
      ignoreReason: response.ignoreReason ?? null,
      statusesHandled: response.statusesHandled,
    });

    return NextResponse.json(response);
  } catch (error) {
    const failureClass = classifyWebhookFailureClass(error);
    const isSignatureFailure = isWebhookSignatureFailure(error);
    if (isSignatureFailure) {
      console.warn("whatsapp_meta_webhook_signature_invalid", {
        correlationId,
        failureClass,
      });
    }

    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "control-plane",
        stage: isSignatureFailure
          ? "webhook_signature_verification"
          : "webhook_context_resolution",
        failure_class: failureClass,
      },
      extra: {
        correlationId,
      },
    });

    const responseStatus = isSignatureFailure ? 401 : 500;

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
