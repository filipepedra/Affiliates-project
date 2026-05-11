import { NextResponse } from "next/server";
import { verifyBridgeHandshake } from "@/lib/mobile-bridge-signing";

export async function POST(request: Request) {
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

  const valid = verifyBridgeHandshake(handshakeId, expectedClerkId, bridgeSig);
  return NextResponse.json({ valid });
}
