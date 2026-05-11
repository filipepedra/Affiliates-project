import {
  BRIDGE_RECOVERY_BASE_BACKOFF_MS,
  BRIDGE_RECOVERY_MAX_BACKOFF_MS,
  bridgeAuthSyncReducer,
  canAcceptAuthenticatedWebState,
  canStartBridgeSync,
  compareBridgeIdentity,
  computeRecoveryBackoffMs,
  getRecoveryRetryDecision,
  initialBridgeAuthSyncState,
  isRecoveryTrigger,
  mapBridgeRouteErrorToFailureKind,
  shouldForceLoginRequiredAfterFailure,
  shouldIgnoreWebAuthStateEvent,
  shouldRunForegroundRefresh,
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

  it("resets recovery metadata after successful sync", () => {
    const retryScheduled = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "RECOVERY_RETRY_SCHEDULED",
      attempt: 2,
    });

    const synced = bridgeAuthSyncReducer(retryScheduled, {
      type: "SYNC_COMPLETED",
      trigger: "desync_recovery",
      at: 123,
    });

    expect(synced.recoveryAttempt).toBe(0);
    expect(synced.terminalFailure).toBe(false);
  });

  it("keeps failed stage while waiting for recovery retry timer", () => {
    const retryScheduled = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "RECOVERY_RETRY_SCHEDULED",
      attempt: 1,
    });

    expect(retryScheduled.stage).toBe("failed");
    expect(retryScheduled.inFlight).toBe(false);
    expect(retryScheduled.recoveryAttempt).toBe(1);
    expect(retryScheduled.terminalFailure).toBe(false);
  });

  it("marks terminal failure when recovery budget is exhausted", () => {
    const exhausted = bridgeAuthSyncReducer(initialBridgeAuthSyncState, {
      type: "RECOVERY_EXHAUSTED",
      failureKind: "network_error",
    });

    expect(exhausted.stage).toBe("failed");
    expect(exhausted.terminalFailure).toBe(true);
    expect(exhausted.failureKind).toBe("network_error");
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
    expect(mapBridgeRouteErrorToFailureKind("identity_mismatch")).toBe(
      "identity_mismatch"
    );
    expect(mapBridgeRouteErrorToFailureKind("unknown_code")).toBe(
      "internal_error"
    );
  });

  it("blocks bridge completion when identity mismatches", () => {
    expect(
      compareBridgeIdentity({
        expectedClerkId: "user_review",
        resolvedClerkId: "user_paiva",
      })
    ).toEqual({ ok: false, reason: "mismatch" });
  });

  it("allows bridge completion when identity matches", () => {
    expect(
      compareBridgeIdentity({
        expectedClerkId: "user_review",
        resolvedClerkId: "user_review",
      })
    ).toEqual({ ok: true });
  });

  it("requires identity on authenticated web state while native session exists", () => {
    expect(
      canAcceptAuthenticatedWebState({
        hasNativeSession: true,
        expectedClerkId: "user_review",
        resolvedClerkId: undefined,
      })
    ).toEqual({ ok: false, reason: "missing_resolved_identity" });

    expect(
      canAcceptAuthenticatedWebState({
        hasNativeSession: false,
      })
    ).toEqual({ ok: true });
  });

  it("identifies recovery triggers", () => {
    expect(isRecoveryTrigger("foreground_refresh")).toBe(true);
    expect(isRecoveryTrigger("desync_recovery")).toBe(true);
    expect(isRecoveryTrigger("web_ready")).toBe(false);
  });

  it("forces login_required only for non-recovery failures", () => {
    expect(shouldForceLoginRequiredAfterFailure("initial")).toBe(true);
    expect(shouldForceLoginRequiredAfterFailure("web_ready")).toBe(true);
    expect(shouldForceLoginRequiredAfterFailure("foreground_refresh")).toBe(
      false
    );
    expect(shouldForceLoginRequiredAfterFailure("desync_recovery")).toBe(false);
  });

  it("calculates exponential backoff for recovery", () => {
    expect(computeRecoveryBackoffMs(0)).toBe(BRIDGE_RECOVERY_BASE_BACKOFF_MS);
    expect(computeRecoveryBackoffMs(1)).toBe(BRIDGE_RECOVERY_BASE_BACKOFF_MS);
    expect(computeRecoveryBackoffMs(2)).toBe(
      BRIDGE_RECOVERY_BASE_BACKOFF_MS * 2
    );
  });

  it("caps recovery backoff at the configured max delay", () => {
    expect(computeRecoveryBackoffMs(10)).toBe(BRIDGE_RECOVERY_MAX_BACKOFF_MS);
  });

  it("returns retry decision for retryable recovery errors", () => {
    const decision = getRecoveryRetryDecision({
      currentAttempt: 0,
      failureKind: "network_error",
      maxRetries: 2,
    });

    expect(decision).toEqual({
      shouldRetry: true,
      nextAttempt: 1,
      delayMs: BRIDGE_RECOVERY_BASE_BACKOFF_MS,
    });
  });

  it("stops retrying after recovery budget is exhausted", () => {
    const decision = getRecoveryRetryDecision({
      currentAttempt: 2,
      failureKind: "network_error",
      maxRetries: 2,
    });

    expect(decision).toEqual({
      shouldRetry: false,
      reason: "retry_budget_exhausted",
    });
  });

  it("does not retry non-retryable recovery failures", () => {
    const decision = getRecoveryRetryDecision({
      currentAttempt: 0,
      failureKind: "missing_server_config",
      maxRetries: 2,
    });

    expect(decision).toEqual({
      shouldRetry: false,
      reason: "non_retryable_failure",
    });

    expect(
      getRecoveryRetryDecision({
        currentAttempt: 0,
        failureKind: "auth_denied",
        maxRetries: 2,
      })
    ).toEqual({
      shouldRetry: false,
      reason: "non_retryable_failure",
    });

    expect(
      getRecoveryRetryDecision({
        currentAttempt: 0,
        failureKind: "invalid_token",
        maxRetries: 2,
      })
    ).toEqual({
      shouldRetry: false,
      reason: "non_retryable_failure",
    });
  });

  it("dedupes repeated web auth state events in the same sync window", () => {
    expect(
      shouldIgnoreWebAuthStateEvent({
        incomingAuthenticated: true,
        previousAuthenticated: true,
        previousAt: 1000,
        nowMs: 4500,
        dedupeWindowMs: 4000,
      })
    ).toBe(true);

    expect(
      shouldIgnoreWebAuthStateEvent({
        incomingAuthenticated: false,
        previousAuthenticated: true,
        previousAt: 1000,
        nowMs: 2000,
        dedupeWindowMs: 4000,
      })
    ).toBe(false);

    expect(
      shouldIgnoreWebAuthStateEvent({
        incomingAuthenticated: true,
        previousAuthenticated: true,
        previousAt: null,
        nowMs: 2000,
        dedupeWindowMs: 4000,
      })
    ).toBe(false);
  });

  it("runs foreground refresh only when session is stale or has never synced", () => {
    expect(
      shouldRunForegroundRefresh({
        hasNativeSession: true,
        inFlight: false,
        lastKnownWebAuthenticated: null,
        lastSyncedAt: null,
        nowMs: 10_000,
      })
    ).toEqual({
      shouldRun: true,
      reason: "no_previous_sync",
    });

    expect(
      shouldRunForegroundRefresh({
        hasNativeSession: true,
        inFlight: false,
        lastKnownWebAuthenticated: null,
        lastSyncedAt: 1000,
        nowMs: 40_000,
        minIntervalMs: 60_000,
      })
    ).toEqual({
      shouldRun: false,
      reason: "recently_synced",
    });

    expect(
      shouldRunForegroundRefresh({
        hasNativeSession: true,
        inFlight: false,
        lastKnownWebAuthenticated: null,
        lastSyncedAt: 1000,
        nowMs: 80_000,
        minIntervalMs: 60_000,
      })
    ).toEqual({
      shouldRun: true,
      reason: "stale_session",
    });
  });

  it("skips foreground refresh when web is already authenticated", () => {
    expect(
      shouldRunForegroundRefresh({
        hasNativeSession: true,
        inFlight: false,
        lastKnownWebAuthenticated: true,
        lastSyncedAt: 1_000,
        nowMs: 80_000,
        minIntervalMs: 60_000,
      })
    ).toEqual({
      shouldRun: false,
      reason: "web_already_authenticated",
    });
  });
});
