import { parseBridgeEventFromNative, parseBridgeEventFromWeb } from "../parser";

describe("bridge parser", () => {
  it("parses web.auth_state", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.auth_state",
        payload: { isAuthenticated: true, clerkId: "user_123" },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.auth_state",
      payload: { isAuthenticated: true, clerkId: "user_123" },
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
          expectedClerkId: "user_expected",
          resolvedClerkId: "user_resolved",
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
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_resolved",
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
        expectedClerkId: undefined,
        resolvedClerkId: undefined,
      },
    });
  });

  it("parses web.open_finance_consent_start", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.open_finance_consent_start",
        payload: {
          authorizationUrl:
            "https://consent.example.com/authorize?state=state-123",
          correlation: {
            consentId: "consent-1",
            state: "state-123",
            callbackPath: "/nova-conexao/callback",
          },
        },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.open_finance_consent_start",
      payload: {
        authorizationUrl:
          "https://consent.example.com/authorize?state=state-123",
        correlation: {
          consentId: "consent-1",
          state: "state-123",
          callbackPath: "/nova-conexao/callback",
        },
      },
    });
  });

  it("parses web.app_stuck", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.app_stuck",
        payload: { reason: "hydration_timeout" },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.app_stuck",
      payload: {
        reason: "hydration_timeout",
      },
    });
  });

  it("drops non-string reason and truncates long web.app_stuck reason", () => {
    const withNonStringReason = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.app_stuck",
        payload: { reason: 10 },
      })
    );
    const withLongReason = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.app_stuck",
        payload: { reason: "x".repeat(256) },
      })
    );

    expect(withNonStringReason).toEqual({
      version: "1.0",
      type: "web.app_stuck",
      payload: {
        reason: undefined,
      },
    });
    expect(withLongReason).toEqual({
      version: "1.0",
      type: "web.app_stuck",
      payload: {
        reason: "x".repeat(128),
      },
    });
  });

  it("drops web.open_finance_consent_start with invalid authorizationUrl", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.open_finance_consent_start",
        payload: {
          correlation: {
            consentId: "consent-1",
          },
        },
      })
    );

    expect(event).toBeNull();
  });

  it("parses web.open_finance_consent_start while dropping invalid correlation fields", () => {
    const event = parseBridgeEventFromWeb(
      JSON.stringify({
        version: "1.0",
        type: "web.open_finance_consent_start",
        payload: {
          authorizationUrl: "https://consent.example.com/authorize",
          correlation: {
            consentId: 10,
            state: true,
            callbackPath: "/nova-conexao/callback",
          },
        },
      })
    );

    expect(event).toEqual({
      version: "1.0",
      type: "web.open_finance_consent_start",
      payload: {
        authorizationUrl: "https://consent.example.com/authorize",
        correlation: {
          consentId: undefined,
          state: undefined,
          callbackPath: "/nova-conexao/callback",
        },
      },
    });
  });
});
