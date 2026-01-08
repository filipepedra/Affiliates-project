import { NextResponse } from "next/server";
import { requestConsentToken } from "@/open-finance/tokenManager";

/**
 * POST /api/open-finance/consent-token
 *
 * Server-side endpoint to request a consent token from Celcoin.
 * This endpoint is responsible for managing sensitive credentials.
 *
 * The credentials (CELCOIN_RP_CLIENT_ID, CELCOIN_RP_CLIENT_SECRET, ONBOARD_API_URL)
 * are kept server-side only and never exposed to the client.
 */
export async function POST() {
  try {
    // Validate that credentials are configured
    if (
      !process.env.CELCOIN_RP_CLIENT_ID ||
      !process.env.CELCOIN_RP_CLIENT_SECRET
    ) {
      console.error(
        "[/api/open-finance/consent-token] Missing Celcoin credentials in environment"
      );
      return NextResponse.json(
        {
          error: "Server configuration error",
          message: "Celcoin credentials are not properly configured",
        },
        { status: 500 }
      );
    }

    if (!process.env.ONBOARD_API_URL) {
      console.error(
        "[/api/open-finance/consent-token] Missing ONBOARD_API_URL in environment"
      );
      return NextResponse.json(
        {
          error: "Server configuration error",
          message: "Onboard API URL is not configured",
        },
        { status: 500 }
      );
    }

    // Request token from Celcoin
    const response = await requestConsentToken();

    // Return the token (access_token and expiration info are safe to return)
    return NextResponse.json(
      {
        access_token: response.access_token,
        expires_in: response.expires_in,
        token_type: response.token_type,
        scope: response.scope,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      "[/api/open-finance/consent-token] Error requesting token:",
      error
    );

    // Return generic error to client (don't leak server-side details)
    return NextResponse.json(
      {
        error: "Failed to request consent token",
        message:
          error instanceof Error ? error.message : "Unknown error occurred",
      },
      { status: 500 }
    );
  }
}
