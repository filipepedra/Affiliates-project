import { NextResponse } from "next/server";
import { Consent, getConsentList } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeConsent } from "@/lib/serializers";

const syncConsentsSchema = z.object({
  cpf: z
    .string()
    .min(11, "CPF must be 11 digits")
    .max(11, "CPF must be 11 digits")
    .regex(/^\d+$/, "CPF must contain only numbers"),
});

// Sync consents from the Open Finance API to the database
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const body = await request.json();
    const result = syncConsentsSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        {
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { cpf } = result.data;

    // Get user from database
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    // Fetch consents from API
    let apiConsents: Consent[] = [];
    try {
      apiConsents = await getConsentList(cpf);
    } catch (error) {
      console.error("Error fetching consents:", error);
      return new NextResponse("Error fetching consents", { status: 500 });
    }

    // Process each consent
    const results = await Promise.all(
      apiConsents.map(async (apiConsent) => {
        try {
          const data = {
            status: apiConsent.status,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
            permissions: apiConsent.permissions,
            creationDateTime: new Date(apiConsent.creationDateTime),
            loggedUserDocumentId: apiConsent.loggedUser.document.identification,
            loggedUserRel: apiConsent.loggedUser.document.rel,
            kind: apiConsent.kind,
            brandId: apiConsent.brandId,
            clientId: apiConsent.clientId,
            organizationName: apiConsent.organizationName,
            organizationLogo: apiConsent.organizationLogo,
            consentTerm: apiConsent.consentTerm,
            consentTermUnit: apiConsent.consentTermUnit,
          };

          const result = await prisma.consent.upsert({
            where: { consentId: apiConsent.id },
            create: {
              userId: dbUser.id,
              consentId: apiConsent.id,
              consentIdUrn: apiConsent.consentId,
              createdAt: new Date(apiConsent.creationDateTime),
              ...data,
            },
            update: data,
          });

          return serializeConsent(result);
        } catch (error) {
          console.error(`Error processing consent ${apiConsent.id}:`, error);
          return null;
        }
      }),
    );

    // Filter out any failed operations
    const successfulResults = results.filter(
      (result): result is NonNullable<typeof result> => result !== null,
    );
    // Failed operations
    const failedResults = results.filter(
      (result): result is null => result === null,
    );

    return NextResponse.json({
      message: "Consents synced successfully",
      updatedCount: successfulResults.length,
      consents: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error syncing consents:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

// Get all consents from the database
export async function GET() {
  try {
    const session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }

    const consents = await prisma.consent.findMany({
      where: { userId: dbUser.id },
      orderBy: [{ statusUpdateDateTime: "desc" }, { status: "asc" }],
    });

    return NextResponse.json(consents.map(serializeConsent));
  } catch (error) {
    console.error("Error fetching consents:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
