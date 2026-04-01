import {
  emitWebAuthState,
  emitWebBridgeResult,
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
        },
      })
    );
  });
});
