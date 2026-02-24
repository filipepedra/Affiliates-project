import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";
import { markConsentResourcesUnavailable } from "@/open-finance/consent-resource-lifecycle";
import * as Sentry from "@sentry/nextjs";
import { auth } from "@clerk/nextjs/server";
import { ConsentStatus } from "@prisma/client";
import { NextResponse } from "next/server";

export async function DELETE(
  request: Request,
  { params }: { params: { consentId: string } }
) {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Erro no banco de dados", { status: 500 });
  }

  const { consentId } = params;

  // Get consent from database
  let dbConsent;
  try {
    dbConsent = await prisma.consent.findUnique({
      where: { consentId, userId: dbUser.id },
    });

    if (!dbConsent) {
      return new NextResponse("Consentimento não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching consent from database:", error);
    return new NextResponse("Erro ao buscar consentimento", { status: 500 });
  }

  // Revoke consent
  let upstreamRevoked = false;
  try {
    await revokeConsent(consentId);
    upstreamRevoked = true;
    const now = new Date();
    const invalidatedResourcesCount = await prisma.$transaction(async tx => {
      await tx.consent.update({
        where: { consentId, userId: dbUser.id },
        data: {
          status: ConsentStatus.REJECTED,
          statusUpdateDateTime: now,
        },
      });

      return markConsentResourcesUnavailable(consentId, tx);
    });

    console.info(
      `Consent ${consentId} revoked and ${invalidatedResourcesCount} resources were marked as UNAVAILABLE`
    );
  } catch (error) {
    if (upstreamRevoked) {
      Sentry.captureException(error, {
        tags: {
          scope: "consents.delete",
          failureType: "upstream_revoked_local_persist_failed",
        },
        extra: {
          consentId,
          userId: dbUser.id,
        },
      });
      console.error(
        "Consent was revoked upstream but local persistence failed:",
        error
      );
    }
    console.error("Error revoking consent:", error);
    return new NextResponse("Erro ao revogar consentimento", { status: 500 });
  }

  return NextResponse.json({ message: "Consentimento revogado com sucesso" });
}
