const BRIDGE_PROTOCOL_VERSION = "1.0" as const;

type BridgePayload = {
  version: typeof BRIDGE_PROTOCOL_VERSION;
  type: string;
  payload: Record<string, unknown>;
};

type LogoutReason = "user" | "expired" | "unknown";
type BridgeResultStatus = "success" | "failed";
type BridgeResultReasonCode =
  | "ticket_missing"
  | "ticket_invalid"
  | "ticket_expired"
  | "ticket_incomplete"
  | "clerk_unavailable"
  | "identity_mismatch"
  | "retry_requested"
  | "reauth_requested"
  | "unknown";
type ConsentCorrelationMetadata = {
  consentId?: string;
  state?: string;
  callbackPath?: string;
};

type ReactNativeWebViewHandle = {
  postMessage: (message: string) => void;
};

type BridgeWindow = Window & {
  ReactNativeWebView?: ReactNativeWebViewHandle;
};

function postBridgePayload(payload: BridgePayload): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  const bridgeWindow = window as BridgeWindow;
  const nativeBridge = bridgeWindow.ReactNativeWebView;

  if (!nativeBridge || typeof nativeBridge.postMessage !== "function") {
    return false;
  }

  try {
    nativeBridge.postMessage(JSON.stringify(payload));
    return true;
  } catch (error) {
    console.warn("[MOBILE_BRIDGE] Failed to post event to native bridge", {
      eventType: payload.type,
      reason:
        error instanceof Error ? error.message : "unknown_post_message_error",
    });
    return false;
  }
}

export function emitWebReady(page?: string): boolean {
  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.ready",
    payload: {
      page,
    },
  });
}

export function emitWebAuthState(isAuthenticated: boolean): boolean {
  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.auth_state",
    payload: {
      isAuthenticated,
    },
  });
}

export function emitWebAuthStateWithIdentity(params: {
  isAuthenticated: boolean;
  clerkId?: string | null;
}): boolean {
  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.auth_state",
    payload: {
      isAuthenticated: params.isAuthenticated,
      clerkId: params.clerkId ?? undefined,
    },
  });
}

export function emitWebLogoutIntent(reason: LogoutReason = "unknown"): boolean {
  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.logout_intent",
    payload: {
      reason,
    },
  });
}

export function emitWebBridgeResult(params: {
  status: BridgeResultStatus;
  reasonCode?: BridgeResultReasonCode;
  handshakeId?: string;
  expectedClerkId?: string;
  resolvedClerkId?: string;
}): boolean {
  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.bridge_result",
    payload: {
      status: params.status,
      reasonCode: params.reasonCode,
      handshakeId: params.handshakeId,
      expectedClerkId: params.expectedClerkId,
      resolvedClerkId: params.resolvedClerkId,
    },
  });
}

function sanitizeAuthorizationUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function emitWebOpenFinanceConsentStart(params: {
  authorizationUrl: string;
  correlation?: ConsentCorrelationMetadata;
}): boolean {
  const sanitizedAuthorizationUrl = sanitizeAuthorizationUrl(
    params.authorizationUrl
  );

  if (!sanitizedAuthorizationUrl) {
    return false;
  }

  return postBridgePayload({
    version: BRIDGE_PROTOCOL_VERSION,
    type: "web.open_finance_consent_start",
    payload: {
      authorizationUrl: sanitizedAuthorizationUrl,
      correlation: {
        consentId: params.correlation?.consentId,
        state: params.correlation?.state,
        callbackPath: params.correlation?.callbackPath,
      },
    },
  });
}
