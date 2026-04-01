import { parseBridgeEventFromNative, parseBridgeEventFromWeb } from "../parser";

describe("bridge parser", () => {
  it("parses web.auth_state", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.auth_state",
        payload: { isAuthenticated: true },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.auth_state",
      payload: { isAuthenticated: true },
    });
  });

  it("parses native.auth_sync_stage", () => {
    const event = parseBridgeEventFromNative(
      JSON.stringify({
        version: "1.0",
        type: "native.auth_sync_stage",
        payload: { stage: "bridging" },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "native.auth_sync_stage",
      payload: { stage: "bridging" },
    });
  });

  it("parses web.bridge_result failed payload", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.bridge_result",
        payload: {
          status: "failed",
          reasonCode: "ticket_expired",
          handshakeId: "initial-123",
        },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.bridge_result",
      payload: {
        status: "failed",
        reasonCode: "ticket_expired",
        handshakeId: "initial-123",
      },
    });
  });

  it("drops native.auth_sync_stage with invalid stage", () => {
    const event = parseBridgeEventFromNative(
      JSON.stringify({
        version: "1.0",
        type: "native.auth_sync_stage",
        payload: { stage: "unknown" },
      })
    );

    expect(event).toBeNull();
  });

  it("drops web.bridge_result with invalid status", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.bridge_result",
        payload: {
          status: "unknown",
        },
      })
    );

    expect(event).toBeNull();
  });

  it("drops unknown reasonCode from web.bridge_result payload", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.bridge_result",
        payload: {
          status: "failed",
          reasonCode: "unexpected_reason",
        },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.bridge_result",
      payload: {
        status: "failed",
        reasonCode: undefined,
        handshakeId: undefined,
      },
    });
  });
});
