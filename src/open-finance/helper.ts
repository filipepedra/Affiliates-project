import axios from "axios";
import queryString from "query-string";
import {
  sanitizeSyncTelemetryExtra,
  sanitizeSyncTelemetryString,
} from "@/lib/telemetry/sync-errors";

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

type AxiosLikeError = {
  response?: {
    status?: number;
    data?: unknown;
  };
  message?: string;
  isAxiosError?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getAxiosLikeError(error: unknown): AxiosLikeError | null {
  if (!isRecord(error)) {
    return null;
  }

  if (axios.isAxiosError?.(error) || "response" in error) {
    return error as AxiosLikeError;
  }

  return null;
}

function getFirstOpenFinanceError(data: unknown) {
  if (!isRecord(data)) {
    return null;
  }

  const errors = data.errors;
  if (Array.isArray(errors) && isRecord(errors[0])) {
    return errors[0];
  }

  return data;
}

function getExpectedBillTransactionsQueryLimitErrorMetadata(error: unknown) {
  const axiosError = getAxiosLikeError(error);
  const status = axiosError?.response?.status;
  const firstError = getFirstOpenFinanceError(axiosError?.response?.data);
  const code =
    typeof firstError?.code === "string" ? firstError.code : undefined;
  const detail =
    typeof firstError?.detail === "string" ? firstError.detail : undefined;

  if (
    status === 422 &&
    code === "UNPROCESSABLE_ENTITY" &&
    detail?.toLowerCase().includes("outside the transaction query limit")
  ) {
    return {
      status,
      code,
      reason: "outside_transaction_query_limit",
    };
  }

  return null;
}

export function isExpectedBillTransactionsQueryLimitError(error: unknown) {
  return Boolean(getExpectedBillTransactionsQueryLimitErrorMetadata(error));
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
  const hasExtra = extra !== undefined;
  const { expectedError, ...loggedExtra } = extra ?? {};
  const safeContext = sanitizeSyncTelemetryString(context);
  const safeLoggedExtra = sanitizeSyncTelemetryExtra(loggedExtra) as Record<
    string,
    unknown
  >;
  const expectedQueryLimitError =
    expectedError === "bill_transactions_query_limit"
      ? getExpectedBillTransactionsQueryLimitErrorMetadata(error)
      : null;
  if (expectedQueryLimitError) {
    console.warn(
      `[Open Finance Expected Error] ${safeContext}:`,
      JSON.stringify({
        ...expectedQueryLimitError,
        ...safeLoggedExtra,
      })
    );
    return;
  }

  const axiosError = getAxiosLikeError(error);
  if (axiosError) {
    console.error(
      `[Open Finance Error] ${safeContext}:`,
      JSON.stringify({
        status: axiosError.response?.status,
        message: sanitizeSyncTelemetryExtra(
          (isRecord(axiosError.response?.data) &&
            axiosError.response.data.message) ||
            axiosError.response?.data ||
            axiosError.message,
          "message"
        ),
        data: sanitizeSyncTelemetryExtra(axiosError.response?.data, "data"),
        ...safeLoggedExtra,
      })
    );
  } else {
    console.error(
      `[Open Finance Error] ${safeContext}:`,
      error instanceof Error
        ? sanitizeSyncTelemetryString(error.message)
        : sanitizeSyncTelemetryExtra(error, "error"),
      hasExtra ? safeLoggedExtra : ""
    );
  }
}
