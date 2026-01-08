import { NextResponse } from "next/server";

export interface EnvValidationConfig {
  requireCelcoinCredentials?: boolean;
  requireOnboardApiUrl?: boolean;
  requirePublicCelcoinApiUrls?: boolean;
  routeName?: string;
}

interface ValidationCheck {
  required: boolean;
  isValid: () => boolean;
  logMessage: string;
  responseMessage: string;
}

/**
 * Validates environment variables required for Open Finance operations.
 * Returns NextResponse with error if validation fails, or null if validation passes.
 */
export function validateOpenFinanceEnv(
  config: EnvValidationConfig
): NextResponse | null {
  const {
    requireCelcoinCredentials = false,
    requireOnboardApiUrl = false,
    requirePublicCelcoinApiUrls = false,
    routeName = "[/api]",
  } = config;

  const checks: ValidationCheck[] = [
    {
      required: requireCelcoinCredentials,
      isValid: () =>
        !!(
          process.env.CELCOIN_RP_CLIENT_ID &&
          process.env.CELCOIN_RP_CLIENT_SECRET
        ),
      logMessage: "Missing Celcoin credentials in environment",
      responseMessage: "Celcoin credentials are not properly configured",
    },
    {
      required: requireOnboardApiUrl,
      isValid: () => !!process.env.ONBOARD_API_URL,
      logMessage: "Missing ONBOARD_API_URL in environment",
      responseMessage: "Onboard API URL is not configured",
    },
    {
      required: requirePublicCelcoinApiUrls,
      isValid: () =>
        !!(
          process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT &&
          process.env.NEXT_PUBLIC_CELCOIN_API_URL
        ),
      logMessage: "Missing public Celcoin API URLs in environment",
      responseMessage: "API endpoints are not properly configured",
    },
  ];

  for (const check of checks) {
    if (check.required && !check.isValid()) {
      console.error(`${routeName} ${check.logMessage}`);
      return NextResponse.json(
        {
          error: "Server configuration error",
          message: check.responseMessage,
        },
        { status: 500 }
      );
    }
  }

  return null;
}
