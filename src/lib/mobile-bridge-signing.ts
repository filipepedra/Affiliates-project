import { createHmac, timingSafeEqual } from "crypto";

const WINDOW_SECONDS = 300;

function currentWindow(): number {
  return Math.floor(Date.now() / 1000 / WINDOW_SECONDS);
}

function signWithSecret(
  secret: string,
  window: number,
  handshakeId: string,
  expectedClerkId: string
): string {
  const payload = `${window}:${handshakeId}:${expectedClerkId}`;
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signBridgeHandshake(
  handshakeId: string,
  expectedClerkId: string
): string {
  const secret = process.env.MOBILE_BRIDGE_SIGNING_SECRET;
  if (!secret) {
    throw new Error("MOBILE_BRIDGE_SIGNING_SECRET not configured");
  }
  return signWithSecret(secret, currentWindow(), handshakeId, expectedClerkId);
}

export function verifyBridgeHandshake(
  handshakeId: string,
  expectedClerkId: string,
  sig: string
): boolean {
  const current = process.env.MOBILE_BRIDGE_SIGNING_SECRET;
  if (!current) {
    return false;
  }
  const previous = process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS;
  // Try current first (hot path), then previous (rotation window).
  const secrets = previous ? [current, previous] : [current];
  let sigBuf: Buffer;
  try {
    sigBuf = Buffer.from(sig, "base64url");
  } catch {
    return false;
  }
  // Accept current window and previous to tolerate boundary races.
  for (const secret of secrets) {
    for (const offset of [0, -1]) {
      const expected = signWithSecret(
        secret,
        currentWindow() + offset,
        handshakeId,
        expectedClerkId
      );
      const expBuf = Buffer.from(expected, "base64url");
      if (sigBuf.length === expBuf.length && timingSafeEqual(sigBuf, expBuf)) {
        return true;
      }
    }
  }
  return false;
}
