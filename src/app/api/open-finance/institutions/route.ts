import { NextResponse } from 'next/server';
import { getAvailableInstitutions } from '@/open-finance/api';

/**
 * GET /api/open-finance/institutions
 *
 * Server-side endpoint to fetch available financial institutions from Celcoin.
 * This ensures the consent token request happens server-side only.
 */
export async function GET() {
  try {
    // Validate that the necessary environment variables are configured
    if (
      !process.env.CELCOIN_RP_CLIENT_ID ||
      !process.env.CELCOIN_RP_CLIENT_SECRET
    ) {
      console.error(
        '[/api/open-finance/institutions] Missing Celcoin credentials in environment'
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
      !process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT ||
      !process.env.ONBOARD_API_URL
    ) {
      console.error(
        '[/api/open-finance/institutions] Missing API configuration in environment'
      );
      return NextResponse.json(
        {
          error: 'Server configuration error',
          message: 'API endpoints are not properly configured',
        },
        { status: 500 }
      );
    }

    // Fetch institutions from the Open Finance API
    const institutions = await getAvailableInstitutions();

    return NextResponse.json(institutions, { status: 200 });
  } catch (error) {
    console.error(
      '[/api/open-finance/institutions] Error fetching institutions:',
      error
    );

    // Return generic error to client (don't leak server-side details)
    return NextResponse.json(
      {
        error: 'Failed to fetch institutions',
        message:
          error instanceof Error ? error.message : 'Unknown error occurred',
      },
      { status: 500 }
    );
  }
}
