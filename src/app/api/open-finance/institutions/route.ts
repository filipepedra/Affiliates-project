import { NextResponse } from 'next/server';
import { getAvailableInstitutions } from '@/open-finance/api';
import { validateOpenFinanceEnv } from '@/lib/api/env-validation';

/**
 * GET /api/open-finance/institutions
 *
 * Server-side endpoint to fetch available financial institutions from Celcoin.
 * This ensures the consent token request happens server-side only.
 */
export async function GET() {
  try {
    // Validate environment configuration
    const envError = validateOpenFinanceEnv({
      requireCelcoinCredentials: true,
      requireOnboardApiUrl: true,
      requirePublicCelcoinApiUrls: true,
      routeName: '[/api/open-finance/institutions]',
    });
    if (envError) return envError;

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
        message: 'An unexpected error occurred while fetching institutions.',
      },
      { status: 500 }
    );
  }
}
