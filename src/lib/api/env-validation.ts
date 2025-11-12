import { NextResponse } from 'next/server';

export interface EnvValidationConfig {
  requireCelcoinCredentials?: boolean;
  requireOnboardApiUrl?: boolean;
  requirePublicCelcoinApiUrls?: boolean;
  routeName?: string;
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
    routeName = '[/api]',
  } = config;

  if (
    requireCelcoinCredentials &&
    (!process.env.CELCOIN_RP_CLIENT_ID || !process.env.CELCOIN_RP_CLIENT_SECRET)
  ) {
    console.error(
      `${routeName} Missing Celcoin credentials in environment`
    );
    return NextResponse.json(
      {
        error: 'Server configuration error',
        message: 'Celcoin credentials are not properly configured',
      },
      { status: 500 }
    );
  }

  if (
    requireOnboardApiUrl &&
    !process.env.ONBOARD_API_URL
  ) {
    console.error(`${routeName} Missing ONBOARD_API_URL in environment`);
    return NextResponse.json(
      {
        error: 'Server configuration error',
        message: 'Onboard API URL is not configured',
      },
      { status: 500 }
    );
  }

  if (
    requirePublicCelcoinApiUrls &&
    (!process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT ||
      !process.env.NEXT_PUBLIC_CELCOIN_API_URL)
  ) {
    console.error(
      `${routeName} Missing public Celcoin API URLs in environment`
    );
    return NextResponse.json(
      {
        error: 'Server configuration error',
        message: 'API endpoints are not properly configured',
      },
      { status: 500 }
    );
  }

  return null;
}
