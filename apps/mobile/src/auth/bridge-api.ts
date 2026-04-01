export type BridgeRouteErrorCode =
  | "missing_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "invalid_token"
  | "missing_server_config"
  | "internal_error"
  | "network_error";

export type BridgeTicketResponse =
  | {
      ok: true;
      bridgeUrl: string;
      ticket: string;
    }
  | {
      ok: false;
      errorCode: BridgeRouteErrorCode;
      status: number;
    };

type RequestBridgeTicketParams = {
  webAppUrl: string;
  bearerToken: string;
  handshakeId: string;
};

function parseErrorCode(value: unknown): BridgeRouteErrorCode {
  if (
    value === "missing_token" ||
    value === "auth_denied" ||
    value === "missing_bridge_claim" ||
    value === "invalid_token" ||
    value === "missing_server_config" ||
    value === "internal_error"
  ) {
    return value;
  }

  return "internal_error";
}

export async function requestBridgeTicket({
  webAppUrl,
  bearerToken,
  handshakeId,
}: RequestBridgeTicketParams): Promise<BridgeTicketResponse> {
  try {
    const origin = new URL(webAppUrl).origin;
    const isSessionFallback = bearerToken.startsWith("session:");
    const fallbackSessionId = isSessionFallback
      ? bearerToken.replace(/^session:/, "").trim()
      : "";

    const response = await fetch(`${origin}/api/mobile/session/bridge`, {
      method: "POST",
      headers: isSessionFallback
        ? {
            "x-mobile-session-id": fallbackSessionId,
            "x-handshake-id": handshakeId,
          }
        : {
            Authorization: `Bearer ${bearerToken}`,
            "x-handshake-id": handshakeId,
          },
    });

    const payload = (await response.json()) as Record<string, unknown>;

    if (!response.ok) {
      return {
        ok: false,
        errorCode: parseErrorCode(payload.error),
        status: response.status,
      };
    }

    const bridgeUrl =
      typeof payload.bridgeUrl === "string" ? payload.bridgeUrl : "";
    const ticket = typeof payload.ticket === "string" ? payload.ticket : "";

    if (!bridgeUrl || !ticket) {
      return {
        ok: false,
        errorCode: "internal_error",
        status: 500,
      };
    }

    return {
      ok: true,
      bridgeUrl,
      ticket,
    };
  } catch {
    return {
      ok: false,
      errorCode: "network_error",
      status: 0,
    };
  }
}
