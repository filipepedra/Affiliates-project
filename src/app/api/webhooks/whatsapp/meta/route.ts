import { createHash, createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME } from "@/lib/notifications/control-plane/weekly-digest-interaction-events";
import { inngest } from "@/inngest/client";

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

function extractQuickReplyPayload(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return null;
  }

  const entry = (body as { entry?: unknown }).entry;
  if (!Array.isArray(entry)) {
    return null;
  }

  const changes = (entry[0] as { changes?: unknown } | undefined)?.changes;
  if (!Array.isArray(changes)) {
    return null;
  }

  const value = (changes[0] as { value?: unknown } | undefined)?.value;
  if (!value || typeof value !== "object") {
    return null;
  }

  const messages = (value as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) {
    return null;
  }

  const message = messages[0] as
    | {
        interactive?: {
          button_reply?: {
            payload?: unknown;
          };
        };
      }
    | undefined;
  const payload = message?.interactive?.button_reply?.payload;

  return typeof payload === "string" ? payload : null;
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

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { success: false, error: "invalid_json" },
      { status: 400 }
    );
  }
  const payload = extractQuickReplyPayload(body);
  if (!payload) {
    return NextResponse.json({ success: true });
  }

  try {
    await inngest.send({
      name: WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME,
      data: {
        token: payload,
        rawBodyHash: createHash("sha256").update(rawBody).digest("hex"),
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: "enqueue_failed" },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
