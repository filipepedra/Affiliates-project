import {
  emitWebAuthState,
  emitWebAuthStateWithIdentity,
  emitWebBridgeResult,
  emitWebOpenFinanceConsentStart,
  emitWebLogoutIntent,
  emitWebReady,
} from "./mobile-bridge-events";

describe("mobile bridge web emitters", () => {
  const originalBridge = (window as Window & { ReactNativeWebView?: unknown })
    .ReactNativeWebView;

  afterEach(() => {
    (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView =
      originalBridge;
    jest.clearAllMocks();
  });

  it("returns false when native bridge is unavailable", () => {
    (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView =
      undefined;

    expect(emitWebAuthState(true)).toBe(false);
  });

  it("posts web.auth_state payload", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(emitWebAuthState(true)).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        version: "1.0",
        type: "web.auth_state",
        payload: { isAuthenticated: true },
      })
    );
  });

  it("posts web.auth_state payload with identity", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(
      emitWebAuthStateWithIdentity({
        isAuthenticated: true,
        clerkId: "user_123",
      })
    ).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        version: "1.0",
        type: "web.auth_state",
        payload: { isAuthenticated: true, clerkId: "user_123" },
      })
    );
  });

  it("posts web.logout_intent payload with reason", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(emitWebLogoutIntent("user")).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        version: "1.0",
        type: "web.logout_intent",
        payload: { reason: "user" },
      })
    );
  });

  it("posts web.ready payload", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(emitWebReady("/")).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        version: "1.0",
        type: "web.ready",
        payload: { page: "/" },
      })
    );
  });

  it("posts web.bridge_result payload", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(
      emitWebBridgeResult({
        status: "failed",
        reasonCode: "ticket_expired",
        handshakeId: "hs-1",
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_resolved",
      })
    ).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        version: "1.0",
        type: "web.bridge_result",
        payload: {
          status: "failed",
          reasonCode: "ticket_expired",
          handshakeId: "hs-1",
          expectedClerkId: "user_expected",
          resolvedClerkId: "user_resolved",
        },
      })
    );
  });

  it("posts web.open_finance_consent_start payload", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(
      emitWebOpenFinanceConsentStart({
        authorizationUrl:
          "https://consent.example.com/authorize?state=state-123",
        correlation: {
          consentId: "consent-1",
          state: "state-123",
          callbackPath: "/nova-conexao/callback",
        },
      })
    ).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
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
  });

  it("returns false for invalid consent authorization url", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(
      emitWebOpenFinanceConsentStart({
        authorizationUrl: "javascript:alert(1)",
      })
    ).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("returns false for non-https consent authorization url", () => {
    const postMessage = jest.fn();
    (
      window as Window & {
        ReactNativeWebView?: { postMessage: (message: string) => void };
      }
    ).ReactNativeWebView = { postMessage };

    expect(
      emitWebOpenFinanceConsentStart({
        authorizationUrl: "http://consent.example.com/authorize",
      })
    ).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
});
