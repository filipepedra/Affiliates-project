export const BRIDGE_PROTOCOL_VERSION = "1.0" as const;

export type BridgeProtocolVersion = typeof BRIDGE_PROTOCOL_VERSION;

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
        status: "success" | "failed";
        reasonCode?: string;
        handshakeId?: string;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.auth_state";
      payload: {
        isAuthenticated: boolean;
      };
    }
  | {
      version: BridgeProtocolVersion;
      type: "web.logout_intent";
      payload: {
        reason?: string;
      };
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
