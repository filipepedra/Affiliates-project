import {
  bridgeAuthSyncReducer,
  canStartBridgeSync,
  initialBridgeAuthSyncState,
  mapBridgeRouteErrorToFailureKind,
} from "../bridge-orchestrator";

describe("bridge auth orchestrator", () => {
  it("starts sync and blocks concurrent handshakes", () => {
    const started = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "SYNC_STARTED",
      trigger: "initial",
    });

    expect(started.stage).toBe("requesting_ticket");
    expect(started.inFlight).toBe(true);
    expect(canStartBridgeSync(started)).toBe(false);
  });

  it("moves to bridging and then synced", () => {
    const started = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "SYNC_STARTED",
      trigger: "web_ready",
    });

    const bridging = bridgeAuthSyncReducer(started, {
      type: "SYNC_BRIDGING",
      trigger: "web_ready",
    });

    const synced = bridgeAuthSyncReducer(bridging, {
      type: "SYNC_COMPLETED",
      trigger: "web_ready",
      at: 123,
    });

    expect(bridging.stage).toBe("bridging");
    expect(bridging.inFlight).toBe(true);
    expect(synced.stage).toBe("synced");
    expect(synced.inFlight).toBe(false);
    expect(synced.lastSyncedAt).toBe(123);
    expect(canStartBridgeSync(synced)).toBe(false);
  });

  it("stores terminal failure details", () => {
    const started = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "SYNC_STARTED",
      trigger: "initial",
    });

    const failed = bridgeAuthSyncReducer(started, {
      type: "SYNC_FAILED",
      trigger: "initial",
      failureKind: "missing_bridge_claim",
    });

    expect(failed.stage).toBe("failed");
    expect(failed.failureKind).toBe("missing_bridge_claim");
    expect(failed.inFlight).toBe(false);
    expect(canStartBridgeSync(failed)).toBe(true);
  });

  it("resets sync state when native session is cleared", () => {
    const synced = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "SYNC_COMPLETED",
      trigger: "initial",
      at: 123,
    });

    const reset = bridgeAuthSyncReducer(synced, {
      type: "NATIVE_SESSION_UPDATED",
      hasNativeSession: false,
    });

    expect(reset.hasNativeSession).toBe(false);
    expect(reset.stage).toBe("idle");
    expect(reset.inFlight).toBe(false);
    expect(reset.failureKind).toBeNull();
    expect(reset.lastTrigger).toBeNull();
    expect(reset.lastSyncedAt).toBeNull();
  });

  it("maps bridge route errors to orchestrator failures", () => {
    expect(mapBridgeRouteErrorToFailureKind("auth_denied")).toBe("auth_denied");
    expect(mapBridgeRouteErrorToFailureKind("invalid_token")).toBe(
      "invalid_token"
    );
    expect(mapBridgeRouteErrorToFailureKind("network_error")).toBe(
      "network_error"
    );
    expect(mapBridgeRouteErrorToFailureKind("unknown_code")).toBe(
      "internal_error"
    );
  });
});
