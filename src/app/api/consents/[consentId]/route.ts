import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";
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
    return new NextResponse("Database error", { status: 500 });
  }

  const { consentId } = params;

  // Get consent from database
  let dbConsent;
  try {
    dbConsent = await prisma.consent.findUnique({
      where: { consentId, userId: dbUser.id },
    });

    if (!dbConsent) {
      return new NextResponse("Consent not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching consent from database:", error);
  }

  // Revoke consent
  try {
    await revokeConsent(consentId);
    await prisma.consent.update({
      where: { consentId, userId: dbUser.id },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
  } catch (error) {
    console.error("Error revoking consent:", error);
    return new NextResponse("Error revoking consent", { status: 500 });
  }

  return NextResponse.json({ message: "Consent revoked successfully" });
}
