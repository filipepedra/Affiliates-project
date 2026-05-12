export const BRIDGE_PROTOCOL_VERSION = "1.0" as const;

export type BridgeProtocolVersion = typeof BRIDGE_PROTOCOL_VERSION;
export type BridgeResultStatus = "success" | "failed";
export type BridgeResultReasonCode =
  | "ticket_missing"
  | "ticket_invalid"
  | "ticket_expired"
  | "ticket_incomplete"
  | "clerk_unavailable"
  | "identity_mismatch"
  | "retry_requested"
  | "reauth_requested"
  | "needs_setup"
  | "unknown";

export type BridgeEventFromWeb =
  | {
      version: BridgeProtocolVersion;
      type: "web.ready";
      payload: {
        page?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.bridge_result";
      payload: {
        status: BridgeResultStatus;
        reasonCode?: BridgeResultReasonCode;
        handshakeId?: string;
        expectedClerkId?: string;
        resolvedClerkId?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.auth_state";
      payload: {
        isAuthenticated: boolean;
        clerkId?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.logout_intent";
      payload: {
        reason?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.app_stuck";
      payload: {
        reason?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.open_finance_consent_start";
      payload: {
        authorizationUrl: string;
        correlation?: {
          consentId?: string;
          state?: string;
          callbackPath?: string;
        };
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.app_stuck";
      payload: Record<string, never>;
    };

export type BridgeEventFromNative =
  | {
      version: BridgeProtocolVersion;
      type: "native.app_lifecycle";
      payload: {
        state: "active" | "inactive" | "background";
        at: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "native.session_hint";
      payload: {
        hasNativeSession: boolean;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "native.auth_sync_stage";
      payload: {
        stage: "requesting_ticket" | "bridging" | "synced" | "failed";
      };
    };
