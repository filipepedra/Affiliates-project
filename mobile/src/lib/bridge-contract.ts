export const BRIDGE_PROTOCOL_VERSION = 1 as const;

type BridgeBaseEvent = {
  version: typeof BRIDGE_PROTOCOL_VERSION;
  type: string;
};

export type NativeLifecycleState = "active" | "inactive" | "background";

export type BridgeEventFromNative =
  | (BridgeBaseEvent & {
      type: "native.lifecycle";
      state: NativeLifecycleState;
    })
  | (BridgeBaseEvent & {
      type: "native.session_hint";
      hasNativeSession: boolean;
    });

export type BridgeEventFromWeb =
  | (BridgeBaseEvent & {
      type: "web.auth_state";
      authenticated: boolean;
    })
  | (BridgeBaseEvent & {
      type: "web.logout_intent";
      reason?: "user" | "expired" | "unknown";
    });

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasValidVersion(event: Record<string, unknown>): boolean {
  return event.version === BRIDGE_PROTOCOL_VERSION;
}

function isBridgeEventFromWeb(
  event: Record<string, unknown>
): event is BridgeEventFromWeb {
  if (!hasValidVersion(event) || typeof event.type !== "string") {
    return false;
  }

  if (event.type === "web.auth_state") {
    return typeof event.authenticated === "boolean";
  }

  if (event.type === "web.logout_intent") {
    return (
      typeof event.reason === "undefined" ||
      event.reason === "user" ||
      event.reason === "expired" ||
      event.reason === "unknown"
    );
  }

  return false;
}

export function serializeBridgeEventFromNative(
  event: BridgeEventFromNative
): string {
  return JSON.stringify(event);
}

export function parseBridgeEventFromWeb(
  payload: string
): BridgeEventFromWeb | null {
  try {
    const parsedPayload = JSON.parse(payload) as unknown;
    if (!isRecord(parsedPayload) || !isBridgeEventFromWeb(parsedPayload)) {
      return null;
    }
    return parsedPayload;
  } catch {
    return null;
  }
}

export function createNativeLifecycleEvent(
  state: NativeLifecycleState
): BridgeEventFromNative {
  return {
    version: BRIDGE_PROTOCOL_VERSION,
    type: "native.lifecycle",
    state,
  };
}

export function createNativeSessionHintEvent(
  hasNativeSession: boolean
): BridgeEventFromNative {
  return {
    version: BRIDGE_PROTOCOL_VERSION,
    type: "native.session_hint",
    hasNativeSession,
  };
}
