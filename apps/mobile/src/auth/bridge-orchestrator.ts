export type AuthSyncStage =
  | "idle"
  | "requesting_ticket"
  | "bridging"
  | "synced"
  | "failed";

export const BRIDGE_RECOVERY_MAX_RETRIES = 2;
export const BRIDGE_RECOVERY_BASE_BACKOFF_MS = 1200;
export const BRIDGE_RECOVERY_MAX_BACKOFF_MS = 8000;
export const BRIDGE_FOREGROUND_REFRESH_MIN_INTERVAL_MS = 60_000;
export const BRIDGE_AUTH_EVENT_DEDUPE_WINDOW_MS = 4000;

export type AuthSyncTrigger =
  | "initial"
  | "web_ready"
  | "foreground_refresh"
  | "desync_recovery";

export type AuthFailureKind =
  | "missing_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "invalid_token"
  | "missing_server_config"
  | "network_error"
  | "internal_error"
  | "web_stuck"
  | "logout_sync_failed"
  | "identity_mismatch";

export type ReauthenticateFailureKind =
  | AuthFailureKind
  | "bridge_reauth_requested";

export type BridgeAuthSyncState = {
  stage: AuthSyncStage;
  inFlight: boolean;
  hasNativeSession: boolean;
  lastTrigger: AuthSyncTrigger | null;
  failureKind: AuthFailureKind | null;
  lastSyncedAt: number | null;
  recoveryAttempt: number;
  terminalFailure: boolean;
};

export const initialBridgeAuthSyncState: BridgeAuthSyncState = {
  stage: "idle",
  inFlight: false,
  hasNativeSession: false,
  lastTrigger: null,
  failureKind: null,
  lastSyncedAt: null,
  recoveryAttempt: 0,
  terminalFailure: false,
};

export type BridgeAuthSyncAction =
  | { type: "NATIVE_SESSION_UPDATED"; hasNativeSession: boolean }
  | { type: "SYNC_STARTED"; trigger: AuthSyncTrigger }
  | { type: "SYNC_BRIDGING"; trigger: AuthSyncTrigger }
  | { type: "SYNC_COMPLETED"; trigger: AuthSyncTrigger; at: number }
  | { type: "RECOVERY_RETRY_SCHEDULED"; attempt: number }
  | { type: "RECOVERY_EXHAUSTED"; failureKind: AuthFailureKind }
  | {
      type: "SYNC_FAILED";
      trigger: AuthSyncTrigger;
      failureKind: AuthFailureKind;
    };

export function bridgeAuthSyncReducer(
  state: BridgeAuthSyncState,
  action: BridgeAuthSyncAction
): BridgeAuthSyncState {
  switch (action.type) {
    case "NATIVE_SESSION_UPDATED":
      if (!action.hasNativeSession) {
        return {
          ...state,
          hasNativeSession: false,
          stage: "idle",
          inFlight: false,
          lastTrigger: null,
          failureKind: null,
          lastSyncedAt: null,
          recoveryAttempt: 0,
          terminalFailure: false,
        };
      }

      return {
        ...state,
        hasNativeSession: true,
      };
    case "SYNC_STARTED":
      return {
        ...state,
        stage: "requesting_ticket",
        inFlight: true,
        lastTrigger: action.trigger,
        failureKind: null,
        terminalFailure: false,
      };
    case "SYNC_BRIDGING":
      return {
        ...state,
        stage: "bridging",
        inFlight: true,
        lastTrigger: action.trigger,
      };
    case "SYNC_COMPLETED":
      return {
        ...state,
        stage: "synced",
        inFlight: false,
        lastTrigger: action.trigger,
        failureKind: null,
        lastSyncedAt: action.at,
        recoveryAttempt: 0,
        terminalFailure: false,
      };
    case "RECOVERY_RETRY_SCHEDULED":
      return {
        ...state,
        inFlight: false,
        stage: "failed",
        recoveryAttempt: action.attempt,
        terminalFailure: false,
      };
    case "RECOVERY_EXHAUSTED":
      return {
        ...state,
        stage: "failed",
        inFlight: false,
        failureKind: action.failureKind,
        terminalFailure: true,
      };
    case "SYNC_FAILED":
      return {
        ...state,
        stage: "failed",
        inFlight: false,
        lastTrigger: action.trigger,
        failureKind: action.failureKind,
      };
    default:
      return state;
  }
}

export function canStartBridgeSync(state: BridgeAuthSyncState): boolean {
  return (
    !state.inFlight && (state.stage === "idle" || state.stage === "failed")
  );
}

export function isRecoveryTrigger(trigger: AuthSyncTrigger): boolean {
  return trigger === "foreground_refresh" || trigger === "desync_recovery";
}

export function shouldForceLoginRequiredAfterFailure(
  trigger: AuthSyncTrigger
): boolean {
  return !isRecoveryTrigger(trigger);
}

export function computeRecoveryBackoffMs(
  attempt: number,
  baseMs = BRIDGE_RECOVERY_BASE_BACKOFF_MS
): number {
  const normalizedAttempt = Math.max(1, attempt);
  return Math.min(
    BRIDGE_RECOVERY_MAX_BACKOFF_MS,
    baseMs * Math.pow(2, normalizedAttempt - 1)
  );
}

export type RecoveryRetryDecision =
  | {
      shouldRetry: true;
      nextAttempt: number;
      delayMs: number;
    }
  | {
      shouldRetry: false;
      reason: "retry_budget_exhausted" | "non_retryable_failure";
    };

function isRetryableRecoveryFailure(failureKind: AuthFailureKind): boolean {
  return failureKind === "network_error" || failureKind === "internal_error";
}

export function getRecoveryRetryDecision(params: {
  currentAttempt: number;
  failureKind: AuthFailureKind;
  maxRetries?: number;
}): RecoveryRetryDecision {
  const maxRetries = params.maxRetries ?? BRIDGE_RECOVERY_MAX_RETRIES;
  if (!isRetryableRecoveryFailure(params.failureKind)) {
    return {
      shouldRetry: false,
      reason: "non_retryable_failure",
    };
  }

  if (params.currentAttempt >= maxRetries) {
    return {
      shouldRetry: false,
      reason: "retry_budget_exhausted",
    };
  }

  const nextAttempt = params.currentAttempt + 1;
  return {
    shouldRetry: true,
    nextAttempt,
    delayMs: computeRecoveryBackoffMs(nextAttempt),
  };
}

export function shouldIgnoreWebAuthStateEvent(params: {
  incomingAuthenticated: boolean;
  previousAuthenticated: boolean | null;
  previousAt: number | null;
  nowMs: number;
  dedupeWindowMs?: number;
}): boolean {
  if (params.previousAuthenticated === null || params.previousAt === null) {
    return false;
  }

  if (params.previousAuthenticated !== params.incomingAuthenticated) {
    return false;
  }

  const dedupeWindowMs =
    params.dedupeWindowMs ?? BRIDGE_AUTH_EVENT_DEDUPE_WINDOW_MS;
  return params.nowMs - params.previousAt <= dedupeWindowMs;
}

export type IdentityMatchResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "missing_expected_identity"
        | "missing_resolved_identity"
        | "mismatch";
    };

export function compareBridgeIdentity(params: {
  expectedClerkId?: string | null;
  resolvedClerkId?: string | null;
}): IdentityMatchResult {
  const expectedClerkId = params.expectedClerkId?.trim();
  if (!expectedClerkId) {
    return { ok: false, reason: "missing_expected_identity" };
  }

  const resolvedClerkId = params.resolvedClerkId?.trim();
  if (!resolvedClerkId) {
    return { ok: false, reason: "missing_resolved_identity" };
  }

  if (expectedClerkId !== resolvedClerkId) {
    return { ok: false, reason: "mismatch" };
  }

  return { ok: true };
}

export function canAcceptAuthenticatedWebState(params: {
  hasNativeSession: boolean;
  expectedClerkId?: string | null;
  resolvedClerkId?: string | null;
}): IdentityMatchResult {
  if (!params.hasNativeSession) {
    return { ok: true };
  }

  return compareBridgeIdentity({
    expectedClerkId: params.expectedClerkId,
    resolvedClerkId: params.resolvedClerkId,
  });
}

export type ForegroundRefreshCheck =
  | { shouldRun: true; reason: "stale_session" | "no_previous_sync" }
  | {
      shouldRun: false;
      reason:
        | "no_native_session"
        | "in_flight"
        | "recently_synced"
        | "web_already_authenticated";
    };

export function shouldRunForegroundRefresh(params: {
  hasNativeSession: boolean;
  inFlight: boolean;
  lastKnownWebAuthenticated: boolean | null;
  lastSyncedAt: number | null;
  nowMs: number;
  minIntervalMs?: number;
}): ForegroundRefreshCheck {
  if (!params.hasNativeSession) {
    return {
      shouldRun: false,
      reason: "no_native_session",
    };
  }

  if (params.inFlight) {
    return {
      shouldRun: false,
      reason: "in_flight",
    };
  }

  if (params.lastSyncedAt === null) {
    return {
      shouldRun: true,
      reason: "no_previous_sync",
    };
  }

  if (params.lastKnownWebAuthenticated === true) {
    return {
      shouldRun: false,
      reason: "web_already_authenticated",
    };
  }

  const minIntervalMs =
    params.minIntervalMs ?? BRIDGE_FOREGROUND_REFRESH_MIN_INTERVAL_MS;
  const isStale = params.nowMs - params.lastSyncedAt >= minIntervalMs;
  if (isStale) {
    return {
      shouldRun: true,
      reason: "stale_session",
    };
  }

  return {
    shouldRun: false,
    reason: "recently_synced",
  };
}

export function mapBridgeRouteErrorToFailureKind(
  errorCode: string
): AuthFailureKind {
  switch (errorCode) {
    case "auth_denied":
      return "auth_denied";
    case "missing_token":
      return "missing_token";
    case "missing_bridge_claim":
      return "missing_bridge_claim";
    case "invalid_token":
      return "invalid_token";
    case "missing_server_config":
      return "missing_server_config";
    case "network_error":
      return "network_error";
    case "identity_mismatch":
      return "identity_mismatch";
    default:
      return "internal_error";
  }
}
