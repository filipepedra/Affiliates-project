import { createHmac, timingSafeEqual } from "crypto";

export type WhatsAppWeeklyDigestInteractionTokenPayload = {
  v: 1;
  uid: string;
  pk: string;
  ak: string;
  exp: number;
};

export const INTERACTION_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 8;

export const WEEKLY_DIGEST_INTERACTIVE_ACTION_KEY = "open_weekly_digest";

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Buffer.from(padded, "base64").toString("utf8");
}

export function signWhatsAppWeeklyDigestInteractionToken(params: {
  payload: WhatsAppWeeklyDigestInteractionTokenPayload;
  secret: string;
}): string {
  const encodedPayload = base64UrlEncode(JSON.stringify(params.payload));
  const signature = createHmac("sha256", params.secret)
    .update(encodedPayload)
    .digest("base64url");
  return `v1.${encodedPayload}.${signature}`;
}

export function buildWeeklyDigestInteractionToken(params: {
  userId: string;
  periodKey: string;
  actionKey: string;
  secret: string;
  now?: number;
}): string {
  return signWhatsAppWeeklyDigestInteractionToken({
    secret: params.secret,
    payload: {
      v: 1,
      uid: params.userId,
      pk: params.periodKey,
      ak: params.actionKey,
      exp: (params.now ?? Date.now()) + INTERACTION_TOKEN_TTL_MS,
    },
  });
}

export function verifyWhatsAppWeeklyDigestInteractionToken(params: {
  token: string;
  secret: string;
  now?: number;
}):
  | { ok: true; payload: WhatsAppWeeklyDigestInteractionTokenPayload }
  | { ok: false; reason: "malformed" | "signature" | "expired" } {
  const [version, encodedPayload, signature] = params.token.split(".");
  if (version !== "v1" || !encodedPayload || !signature) {
    return { ok: false, reason: "malformed" };
  }

  const expectedSignature = createHmac("sha256", params.secret)
    .update(encodedPayload)
    .digest("base64url");
  const expected = Buffer.from(expectedSignature, "base64url");
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: "signature" };
  }

  let payload: WhatsAppWeeklyDigestInteractionTokenPayload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  if (
    payload?.v !== 1 ||
    typeof payload.uid !== "string" ||
    typeof payload.pk !== "string" ||
    typeof payload.ak !== "string" ||
    typeof payload.exp !== "number"
  ) {
    return { ok: false, reason: "malformed" };
  }

  const now = params.now ?? Date.now();
  if (payload.exp <= now) {
    return { ok: false, reason: "expired" };
  }

  return { ok: true, payload };
}
