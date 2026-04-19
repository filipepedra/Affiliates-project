import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import {
  handleWeeklyDigestInteraction,
} from "@/lib/notifications/control-plane/weekly-digest-interaction";

export const dynamic = "force-dynamic";

function getEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

function verifySignature(rawBody: string, headerValue: string | null): boolean {
  if (!headerValue?.startsWith("sha256=")) {
    return false;
  }
  const expected = createHmac("sha256", getEnv("WHATSAPP_META_APP_SECRET"))
    .update(rawBody)
    .digest();
  const actual = Buffer.from(headerValue.slice("sha256=".length), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function extractQuickReplyPayload(body: any): string | null {
  const change = body?.entry?.[0]?.changes?.[0]?.value;
  const message = change?.messages?.[0];
  return message?.interactive?.button_reply?.payload ?? null;
}

function buildWebhookResponse(body: string) {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const verifyToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (verifyToken !== getEnv("WHATSAPP_META_WEBHOOK_VERIFY_TOKEN")) {
    return NextResponse.json({ success: false }, { status: 403 });
  }
  return buildWebhookResponse(challenge ?? "");
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifySignature(rawBody, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ success: false }, { status: 403 });
  }

  const body = JSON.parse(rawBody);
  const payload = extractQuickReplyPayload(body);
  if (!payload) {
    return NextResponse.json({ success: true, ignored: true });
  }

  const interactionSecret = getEnv("WHATSAPP_INTERACTION_SIGNING_SECRET");
  const result = await handleWeeklyDigestInteraction({
    token: payload,
    rawBodyHash: createHmac("sha256", interactionSecret)
      .update(rawBody)
      .digest("hex"),
    secret: interactionSecret,
  });

  return NextResponse.json({ success: true, result });
}
