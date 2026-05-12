import {
  BRIDGE_PROTOCOL_VERSION,
  type BridgeResultReasonCode,
  type BridgeEventFromNative,
  type BridgeEventFromWeb,
} from "./contracts";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function isBridgeVersion(
  value: unknown
): value is typeof BRIDGE_PROTOCOL_VERSION {
  return value === BRIDGE_PROTOCOL_VERSION;
}

function isBridgeResultReasonCode(
  value: unknown
): value is BridgeResultReasonCode {
  return (
    value === "ticket_missing" ||
    value === "ticket_invalid" ||
    value === "ticket_expired" ||
    value === "ticket_incomplete" ||
    value === "clerk_unavailable" ||
    value === "identity_mismatch" ||
    value === "retry_requested" ||
    value === "reauth_requested" ||
    value === "needs_setup" ||
    value === "unknown"
  );
}

function parseJson(raw: unknown): unknown | null {
  if (typeof raw !== "string") {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseEventReason(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  return value.slice(0, 128);
}

function parseWebEvent(record: UnknownRecord): BridgeEventFromWeb | null {
  if (!isBridgeVersion(record.version)) {
    return null;
  }

  if (!isRecord(record.payload)) {
    return null;
  }

  if (record.type === "web.ready") {
    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.ready",
      payload: {
        page:
          typeof record.payload.page === "string"
            ? record.payload.page
            : undefined,
      },
    };
  }

  if (record.type === "web.auth_state") {
    if (typeof record.payload.isAuthenticated !== "boolean") {
      return null;
    }

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.auth_state",
      payload: {
        isAuthenticated: record.payload.isAuthenticated,
        clerkId:
          typeof record.payload.clerkId === "string"
            ? record.payload.clerkId
            : undefined,
      },
    };
  }

  if (record.type === "web.bridge_result") {
    const status = record.payload.status;
    if (status !== "success" && status !== "failed") {
      return null;
    }

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.bridge_result",
      payload: {
        status,
        reasonCode: isBridgeResultReasonCode(record.payload.reasonCode)
          ? record.payload.reasonCode
          : undefined,
        handshakeId:
          typeof record.payload.handshakeId === "string"
            ? record.payload.handshakeId
            : undefined,
        expectedClerkId:
          typeof record.payload.expectedClerkId === "string"
            ? record.payload.expectedClerkId
            : undefined,
        resolvedClerkId:
          typeof record.payload.resolvedClerkId === "string"
            ? record.payload.resolvedClerkId
            : undefined,
      },
    };
  }

  if (record.type === "web.logout_intent") {
    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.logout_intent",
      payload: {
        reason:
          typeof record.payload.reason === "string"
            ? record.payload.reason
            : undefined,
      },
    };
  }

  if (record.type === "web.app_stuck") {
    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.app_stuck",
      payload: {
        reason: parseEventReason(record.payload.reason),
      },
    };
  }

  if (record.type === "web.open_finance_consent_start") {
    if (typeof record.payload.authorizationUrl !== "string") {
      return null;
    }

    const correlation = isRecord(record.payload.correlation)
      ? {
          consentId:
            typeof record.payload.correlation.consentId === "string"
              ? record.payload.correlation.consentId
              : undefined,
          state:
            typeof record.payload.correlation.state === "string"
              ? record.payload.correlation.state
              : undefined,
          callbackPath:
            typeof record.payload.correlation.callbackPath === "string"
              ? record.payload.correlation.callbackPath
              : undefined,
        }
      : undefined;

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.open_finance_consent_start",
      payload: {
        authorizationUrl: record.payload.authorizationUrl,
        correlation,
      },
    };
  }

  return null;
}

function parseNativeEvent(record: UnknownRecord): BridgeEventFromNative | null {
  if (!isBridgeVersion(record.version)) {
    return null;
  }

  if (!isRecord(record.payload)) {
    return null;
  }

  if (record.type === "native.session_hint") {
    if (typeof record.payload.hasNativeSession !== "boolean") {
      return null;
    }

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "native.session_hint",
      payload: {
        hasNativeSession: record.payload.hasNativeSession,
      },
    };
  }

  if (record.type === "native.app_lifecycle") {
    const state = record.payload.state;
    const at = record.payload.at;

    if (
      (state !== "active" && state !== "inactive" && state !== "background") ||
      typeof at !== "string"
    ) {
      return null;
    }

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "native.app_lifecycle",
      payload: {
        state,
        at,
      },
    };
  }

  if (record.type === "native.auth_sync_stage") {
    const stage = record.payload.stage;

    if (
      stage !== "requesting_ticket" &&
      stage !== "bridging" &&
      stage !== "synced" &&
      stage !== "failed"
    ) {
      return null;
    }

    return {
      version: BRIDGE_PROTOCOL_VERSION,
      type: "native.auth_sync_stage",
      payload: {
        stage,
      },
    };
  }

  return null;
}

export function parseBridgeEventFromWeb(
  raw: unknown
): BridgeEventFromWeb | null {
  const parsed = parseJson(raw);
  if (!isRecord(parsed)) {
    return null;
  }

  return parseWebEvent(parsed);
}

export function parseBridgeEventFromNative(
  raw: unknown
): BridgeEventFromNative | null {
  const parsed = parseJson(raw);
  if (!isRecord(parsed)) {
    return null;
  }

  return parseNativeEvent(parsed);
}
