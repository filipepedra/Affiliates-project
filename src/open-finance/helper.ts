import axios from "axios";
import queryString from "query-string";
import { AxiosError } from "axios";

const baseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL;
// Server-only credentials for Open Finance token requests
const clientId = process.env.CELCOIN_RP_CLIENT_ID;
const clientSecret = process.env.CELCOIN_RP_CLIENT_SECRET;

export type OpenFinanceTokenResponse = {
  upgraded: boolean;
  access_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  "not-before-policy": number;
  links: {
    self: string;
  };
  meta: {
    requestDateTime: string;
  };
};

export async function requestOpenFinanceToken(
  consentScope: string
): Promise<OpenFinanceTokenResponse> {
  if (!clientId || !clientSecret) {
    throw new Error("OpenFinance client credentials are not configured");
  }

  const params = queryString.stringify({
    client_id: clientId,
    client_secret: clientSecret,
    scope: `consent:${consentScope}`,
  });

  const resp = await axios.post<OpenFinanceTokenResponse>(
    `${baseURL}/api/open-keys/token`,
    params,
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    }
  );
  return resp.data;
}

/**
 * Logs Open Finance API errors in a consistent format.
 * @param context - Contextual message or operation being performed
 * @param error - The error object (can be AxiosError or generic Error)
 * @param extra - Optional extra data to log
 */
export function logOpenFinanceError(
  context: string,
  error: unknown,
  extra?: Record<string, unknown>
) {
  if (error instanceof AxiosError) {
    console.error(
      `[Open Finance Error] ${context}:`,
      JSON.stringify({
        status: error.response?.status,
        message:
          error.response?.data?.message ||
          error.response?.data ||
          error.message,
        data: error.response?.data,
        ...extra,
      })
    );
  } else {
    console.error(`[Open Finance Error] ${context}:`, error, extra || "");
  }
}
