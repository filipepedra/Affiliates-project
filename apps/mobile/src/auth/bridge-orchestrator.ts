export type AuthSyncStage =
  | "idle"
  | "requesting_ticket"
  | "bridging"
  | "synced"
  | "failed";

export type AuthSyncTrigger = "initial" | "web_ready";

export type AuthFailureKind =
  | "missing_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "invalid_token"
  | "missing_server_config"
  | "network_error"
  | "internal_error"
  | "logout_sync_failed";

export type BridgeAuthSyncState = {
  stage: AuthSyncStage;
  inFlight: boolean;
  hasNativeSession: boolean;
  lastTrigger: AuthSyncTrigger | null;
  failureKind: AuthFailureKind | null;
  lastSyncedAt: number | null;
};

export const initialBridgeAuthSyncState: BridgeAuthSyncState = {
  stage: "idle",
  inFlight: false,
  hasNativeSession: false,
  lastTrigger: null,
  failureKind: null,
  lastSyncedAt: null,
};

export type BridgeAuthSyncAction =
  | { type: "NATIVE_SESSION_UPDATED"; hasNativeSession: boolean }
  | { type: "SYNC_STARTED"; trigger: AuthSyncTrigger }
  | { type: "SYNC_BRIDGING"; trigger: AuthSyncTrigger }
  | { type: "SYNC_COMPLETED"; trigger: AuthSyncTrigger; at: number }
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
    default:
      return "internal_error";
  }
}
