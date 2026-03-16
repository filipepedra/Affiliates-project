import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createConsentDirectly as createConsentFromOpenFinance } from "@/open-finance/api";
import { validateOpenFinanceEnv } from "@/lib/api/env-validation";
import { prisma } from "@/lib/prisma";
import { isValidCpf, normalizeCpf } from "@/lib/validations/cpf";
import { OPEN_FINANCE_CONSENT_PERMISSIONS_SET } from "@/lib/open-finance/consent-permissions";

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

function isRfc3339DateTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
    value
  );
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
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    // Validate environment configuration
    const envError = validateOpenFinanceEnv({
      requireCelcoinCredentials: true,
      requireOnboardApiUrl: true,
      requirePublicCelcoinApiUrls: true,
      routeName: "[/api/consents/create]",
    });
    if (envError) return envError;

    // Parse and validate request body
    const body = (await request.json()) as CreateConsentRequest;
    const { cpf, brandId, permissions, expirationDateTime } = body;

    // Validate required fields
    if (!cpf || !brandId || !permissions || permissions.length === 0) {
      return NextResponse.json(
        {
          error: "Invalid request",
          message: "Missing required fields: cpf, brandId, permissions",
        },
        { status: 400 }
      );
    }

    const normalizedCpf = normalizeCpf(cpf);
    if (normalizedCpf.length !== 11 || !isValidCpf(normalizedCpf)) {
      return NextResponse.json(
        {
          error: "Invalid request",
          message: "CPF inválido",
        },
        { status: 400 }
      );
    }

    if (
      !permissions.every(
        permission => OPEN_FINANCE_CONSENT_PERMISSIONS_SET.has(permission)
      )
    ) {
      return NextResponse.json(
        {
          error: "Invalid request",
          message: "permissions contém valores inválidos",
        },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
      select: { cpf: true },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (normalizeCpf(dbUser.cpf) !== normalizedCpf) {
      return new NextResponse("CPF não pertence ao usuário autenticado", {
        status: 403,
      });
    }

    if (expirationDateTime !== undefined) {
      if (
        typeof expirationDateTime !== "string" ||
        !isRfc3339DateTime(expirationDateTime)
      ) {
        return NextResponse.json(
          {
            error: "Invalid request",
            message: "expirationDateTime deve estar no formato ISO-8601",
          },
          { status: 400 }
        );
      }

      const parsedExpirationDate = new Date(expirationDateTime);
      if (
        Number.isNaN(parsedExpirationDate.getTime()) ||
        parsedExpirationDate <= new Date()
      ) {
        return NextResponse.json(
          {
            error: "Invalid request",
            message: "expirationDateTime deve ser uma data futura",
          },
          { status: 400 }
        );
      }

      const twelveMonthsFromNow = new Date();
      twelveMonthsFromNow.setFullYear(twelveMonthsFromNow.getFullYear() + 1);
      if (parsedExpirationDate > twelveMonthsFromNow) {
        return NextResponse.json(
          {
            error: "Invalid request",
            message: "expirationDateTime não pode ultrapassar 12 meses",
          },
          { status: 400 }
        );
      }
    }

    // Create consent using the Open Finance API (server-side)
    const consentResponse = await createConsentFromOpenFinance(
      normalizedCpf,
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
    console.error("[/api/consents/create] Error creating consent:", error);

    // Return generic error to client (don't leak server-side details)
    return NextResponse.json(
      {
        error: "Failed to create consent",
        message: "An unexpected error occurred while creating the consent.",
      },
      { status: 500 }
    );
  }
}
