export type BridgeRouteErrorCode =
  | "missing_token"
  | "auth_denied"
  | "missing_bridge_claim"
  | "invalid_token"
  | "missing_server_config"
  | "internal_error"
  | "identity_mismatch"
  | "network_error";

export type BridgeTicketResponse =
  | {
      ok: true;
      bridgeUrl: string;
      expectedClerkId: string;
      expectedEmail?: string;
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

    const response = await fetch(`${origin}/api/mobile/session/bridge`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        "x-handshake-id": handshakeId,
        "x-mobile-webapp-origin": origin,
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
    const expectedClerkId =
      typeof payload.expectedClerkId === "string"
        ? payload.expectedClerkId
        : "";
    const expectedEmail =
      typeof payload.expectedEmail === "string"
        ? payload.expectedEmail
        : undefined;

    if (!bridgeUrl || !expectedClerkId) {
      return {
        ok: false,
        errorCode: "internal_error",
        status: 500,
      };
    }

    return {
      ok: true,
      bridgeUrl,
      expectedClerkId,
      expectedEmail,
    };
  } catch {
    return {
      ok: false,
      errorCode: "network_error",
      status: 0,
    };
  }
}
