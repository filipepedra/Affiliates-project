import { createHmac, timingSafeEqual } from "crypto";

const WINDOW_SECONDS = 300;

function currentWindow(): number {
  return Math.floor(Date.now() / 1000 / WINDOW_SECONDS);
}

function sign(
  window: number,
  handshakeId: string,
  expectedClerkId: string
): string {
  const secret = process.env.MOBILE_BRIDGE_SIGNING_SECRET;
  if (!secret) {
    throw new Error("MOBILE_BRIDGE_SIGNING_SECRET not configured");
  }
  const payload = `${window}:${handshakeId}:${expectedClerkId}`;
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signBridgeHandshake(
  handshakeId: string,
  expectedClerkId: string
): string {
  return sign(currentWindow(), handshakeId, expectedClerkId);
}

export function verifyBridgeHandshake(
  handshakeId: string,
  expectedClerkId: string,
  sig: string
): boolean {
  const secret = process.env.MOBILE_BRIDGE_SIGNING_SECRET;
  if (!secret) {
    return false;
  }
  // Accept current window and previous to tolerate boundary races.
  for (const offset of [0, -1]) {
    const expected = sign(
      currentWindow() + offset,
      handshakeId,
      expectedClerkId
    );
    try {
      const sigBuf = Buffer.from(sig, "base64url");
      const expBuf = Buffer.from(expected, "base64url");
      if (sigBuf.length === expBuf.length && timingSafeEqual(sigBuf, expBuf)) {
        return true;
      }
    } catch {
      // length mismatch or invalid base64 — not valid
    }
  }
  return false;
}
