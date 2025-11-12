import { NextResponse } from 'next/server';
import { createConsentDirectly as createConsentFromOpenFinance } from '@/open-finance/api';

export interface CreateConsentRequest {
  cpf: string;
  brandId: string;
  permissions: string[];
  expirationDateTime?: string;
}

export interface CreateConsentResponse {
  authorizationUrl: string;
  id: string;
}

/**
 * POST /api/consents/create
 *
 * Server-side endpoint to create a consent with Celcoin Open Finance.
 * This endpoint ensures that sensitive credentials are never exposed to the client.
 *
 * The credentials (CELCOIN_RP_CLIENT_ID, CELCOIN_RP_CLIENT_SECRET, ONBOARD_API_URL)
 * and the token request are kept entirely server-side.
 */
export async function POST(request: Request) {
  try {
    // Validate that credentials are configured
    if (
      !process.env.CELCOIN_RP_CLIENT_ID ||
      !process.env.CELCOIN_RP_CLIENT_SECRET
    ) {
      console.error(
        '[/api/consents/create] Missing Celcoin credentials in environment'
      );
      return NextResponse.json(
        {
          error: 'Server configuration error',
          message: 'Celcoin credentials are not properly configured',
        },
        { status: 500 }
      );
    }

    if (!process.env.ONBOARD_API_URL) {
      console.error(
        '[/api/consents/create] Missing ONBOARD_API_URL in environment'
      );
      return NextResponse.json(
        {
          error: 'Server configuration error',
          message: 'Onboard API URL is not configured',
        },
        { status: 500 }
      );
    }

    if (
      !process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT ||
      !process.env.NEXT_PUBLIC_CELCOIN_API_URL
    ) {
      console.error(
        '[/api/consents/create] Missing public Celcoin API URLs in environment'
      );
      return NextResponse.json(
        {
          error: 'Server configuration error',
          message: 'API endpoints are not properly configured',
        },
        { status: 500 }
      );
    }

    // Parse and validate request body
    const body = (await request.json()) as CreateConsentRequest;
    const { cpf, brandId, permissions, expirationDateTime } = body;

    // Validate required fields
    if (!cpf || !brandId || !permissions || permissions.length === 0) {
      return NextResponse.json(
        {
          error: 'Invalid request',
          message: 'Missing required fields: cpf, brandId, permissions',
        },
        { status: 400 }
      );
    }

    // Create consent using the Open Finance API (server-side)
    const consentResponse = await createConsentFromOpenFinance(
      cpf,
      brandId,
      permissions,
      expirationDateTime
    );

    // Return only the authorization URL and consent ID to the client
    return NextResponse.json<CreateConsentResponse>(
      {
        authorizationUrl: consentResponse.authorizationUrl,
        id: consentResponse.id,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[/api/consents/create] Error creating consent:', error);

    // Return generic error to client (don't leak server-side details)
    return NextResponse.json(
      {
        error: 'Failed to create consent',
        message:
          error instanceof Error ? error.message : 'Unknown error occurred',
      },
      { status: 500 }
    );
  }
}
