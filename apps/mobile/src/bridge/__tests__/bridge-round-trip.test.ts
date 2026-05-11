import { parseBridgeEventFromWeb } from "../parser";
import { mapBridgeRouteErrorToFailureKind } from "../../auth/bridge-orchestrator";

function makeWebBridgeResultPayload(
  overrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    version: "1.0",
    type: "web.bridge_result",
    payload: {
      status: "failed",
      reasonCode: "identity_mismatch",
      handshakeId: "hs-round-trip-1",
      expectedClerkId: "user_expected",
      resolvedClerkId: "user_resolved",
      ...overrides,
    },
  });
}

describe("bridge round-trip: web emit → native parse → orchestrator", () => {
  it("identity_mismatch payload parses end-to-end with all fields intact", () => {
    const parsed = parseBridgeEventFromWeb(makeWebBridgeResultPayload());

    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe("web.bridge_result");
    if (parsed?.type !== "web.bridge_result") {
      throw new Error("type guard failed");
    }
    expect(parsed.payload.status).toBe("failed");
    expect(parsed.payload.reasonCode).toBe("identity_mismatch");
    expect(parsed.payload.handshakeId).toBe("hs-round-trip-1");
    expect(parsed.payload.expectedClerkId).toBe("user_expected");
    expect(parsed.payload.resolvedClerkId).toBe("user_resolved");
  });

  it("identity_mismatch reason code maps to correct orchestrator failure kind", () => {
    const parsed = parseBridgeEventFromWeb(makeWebBridgeResultPayload());

    const reasonCode =
      parsed?.type === "web.bridge_result"
        ? parsed.payload.reasonCode
        : undefined;

    const failureKind = mapBridgeRouteErrorToFailureKind(
      reasonCode ?? "unknown"
    );
    expect(failureKind).toBe("identity_mismatch");
  });

  it("success payload with matching identity parses correctly", () => {
    const payload = JSON.stringify({
      version: "1.0",
      type: "web.bridge_result",
      payload: {
        status: "success",
        handshakeId: "hs-success-1",
        expectedClerkId: "user_a",
        resolvedClerkId: "user_a",
      },
    });

    const parsed = parseBridgeEventFromWeb(payload);

    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe("web.bridge_result");
    if (parsed?.type !== "web.bridge_result") {
      throw new Error("type guard failed");
    }
    expect(parsed.payload.status).toBe("success");
    expect(parsed.payload.reasonCode).toBeUndefined();
    expect(parsed.payload.expectedClerkId).toBe("user_a");
    expect(parsed.payload.resolvedClerkId).toBe("user_a");
  });

  it("payload with unrecognised reasonCode produces undefined reasonCode after parse", () => {
    const parsed = parseBridgeEventFromWeb(
      makeWebBridgeResultPayload({ reasonCode: "not_a_real_code" })
    );

    expect(parsed?.type).toBe("web.bridge_result");
    if (parsed?.type !== "web.bridge_result") {
      throw new Error("type guard failed");
    }
    expect(parsed.payload.reasonCode).toBeUndefined();
  });

  it("malformed JSON returns null", () => {
    expect(parseBridgeEventFromWeb("not-json")).toBeNull();
  });

  it("wrong protocol version returns null", () => {
    const payload = JSON.stringify({
      version: "2.0",
      type: "web.bridge_result",
      payload: { status: "success" },
    });
    expect(parseBridgeEventFromWeb(payload)).toBeNull();
  });
});
