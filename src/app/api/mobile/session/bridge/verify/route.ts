import { NextResponse } from "next/server";
import { verifyBridgeHandshake } from "@/lib/mobile-bridge-signing";

const BRIDGE_SIG_LENGTH = 43; // base64url of 32-byte SHA-256
const HANDSHAKE_ID_MAX = 80;
const CLERK_ID_MAX = 133; // "user_" + 128

const WINDOW_MS = 60_000;
const MAX_VERIFY_REQUESTS = 20;
const verifyIpMap = new Map<string, number[]>();

function isVerifyRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (verifyIpMap.get(ip) ?? []).filter(
    t => now - t < WINDOW_MS
  );
  if (timestamps.length >= MAX_VERIFY_REQUESTS) {
    verifyIpMap.set(ip, timestamps);
    return true;
  }
  verifyIpMap.set(ip, [...timestamps, now]);
  if (timestamps.length === 0) {
    // Evict entry if the only timestamp we just added is the first in this window —
    // clean up keys that were idle long enough to have an empty filtered array.
  }
  return false;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  if (isVerifyRateLimited(ip)) {
    return NextResponse.json({ valid: false }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ valid: false });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ valid: false });
  }

  const { handshakeId, expectedClerkId, bridgeSig } = body as Record<
    string,
    unknown
  >;

  if (
    typeof handshakeId !== "string" ||
    typeof expectedClerkId !== "string" ||
    typeof bridgeSig !== "string"
  ) {
    return NextResponse.json({ valid: false });
  }

  if (
    handshakeId.length > HANDSHAKE_ID_MAX ||
    expectedClerkId.length > CLERK_ID_MAX ||
    bridgeSig.length !== BRIDGE_SIG_LENGTH
  ) {
    return NextResponse.json({ valid: false });
  }

  const valid = verifyBridgeHandshake(handshakeId, expectedClerkId, bridgeSig);
  return NextResponse.json({ valid });
}
