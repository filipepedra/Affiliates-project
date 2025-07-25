import { NextResponse } from "next/server";
import { Consent, getConsentList } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeConsent } from "@/lib/serializers";
import { isAfter } from "date-fns";
import { logOpenFinanceError } from "@/open-finance/helper";

const syncConsentsSchema = z.object({
  cpf: z
    .string()
    .min(11, "CPF must be 11 digits")
    .max(11, "CPF must be 11 digits")
    .regex(/^\d+$/, "CPF must contain only numbers"),
});

// Sync consents from the Open Finance API to the database
export async function POST(request: Request) {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  // Validate request body
  let validatedData;
  try {
    const body = await request.json();
    const result = syncConsentsSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        {
          message: "Invalid request body",
          errors: result.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    validatedData = result.data;
  } catch (error) {
    console.error("Error validating request body:", error);
    return new NextResponse("Invalid request body", { status: 400 });
  }

  const { cpf } = validatedData;

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch consents from API
  let apiConsents: Consent[] = [];
  try {
    apiConsents = await getConsentList(cpf);
  } catch (error) {
    logOpenFinanceError("Error fetching consents from API", error);
    return new NextResponse("[Open Finance Error] Error fetching consents", {
      status: 500,
    });
  }

  // Process each consent
  let results;
  try {
    results = await Promise.all(
      apiConsents
        // Due to a bug in the Open Finance API, we need to filter out consents created after 2025-07-15
        .filter(consent => {
          if (!consent.statusUpdateDateTime) return false;
          return isAfter(
            new Date(consent.statusUpdateDateTime),
            new Date("2025-07-15")
          );
        })
        .map(async apiConsent => {
          try {
            const data = {
              status: apiConsent.status,
              statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
              permissions: apiConsent.permissions,
              creationDateTime: new Date(apiConsent.creationDateTime),
              loggedUserDocumentId:
                apiConsent.loggedUser.document.identification,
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
        })
    );
  } catch (error) {
    console.error("Error processing consents:", error);
    return new NextResponse("Error processing consents", { status: 500 });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(result => result !== null);
    const failedResults = results.filter(result => result === null);

    return NextResponse.json({
      message: "Consents synced successfully",
      updatedCount: successfulResults.length,
      consents: successfulResults.sort((a, b) => {
        return b.statusUpdatedAt?.getTime() - a.statusUpdatedAt?.getTime();
      }),
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error("Error preparing response:", error);
    return new NextResponse("Error preparing response", { status: 500 });
  }
}

// Get all consents from the database
export async function GET() {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Authentication error", { status: 401 });
  }

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("User not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch consents from database
  let consents;
  try {
    consents = await prisma.consent.findMany({
      where: { userId: dbUser.id },
      orderBy: [{ statusUpdateDateTime: "desc" }, { status: "asc" }],
    });
  } catch (error) {
    console.error("Error fetching consents from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return consents
  try {
    return NextResponse.json(consents.map(serializeConsent));
  } catch (error) {
    console.error("Error serializing consents:", error);
    return new NextResponse("Error processing consents", { status: 500 });
  }
}
