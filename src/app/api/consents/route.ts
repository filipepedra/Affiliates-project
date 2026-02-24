import { NextResponse } from "next/server";
import { Consent, getConsentList } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { serializeConsent } from "@/lib/serializers";
import { logOpenFinanceError } from "@/open-finance/helper";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";
import {
  MAX_CONSENT_REPLAY_SAMPLE_SIZE,
  requestConsentReplayOnActiveJob,
} from "@/open-finance/consent-replay";
import { ConsentStatus, SyncJobStatus, SyncTrigger } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";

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
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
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
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  let apiConsents: Consent[] = [];
  let existingConsentStatusById: Map<string, ConsentStatus | null> = new Map();
  let shouldSkipImmediateSync = false;
  const [apiConsentsResult, existingConsentsResult] = await Promise.allSettled([
    getConsentList(cpf),
    prisma.consent.findMany({
      where: { userId: dbUser.id },
      select: {
        consentId: true,
        status: true,
      },
    }),
  ]);

  if (apiConsentsResult.status === "rejected") {
    logOpenFinanceError(
      "Error fetching consents from API",
      apiConsentsResult.reason
    );
    return new NextResponse("[Open Finance Error] Error fetching consents", {
      status: 500,
    });
  }
  apiConsents = apiConsentsResult.value;

  if (existingConsentsResult.status === "fulfilled") {
    existingConsentStatusById = new Map(
      existingConsentsResult.value.map(consent => [
        consent.consentId,
        consent.status,
      ])
    );
  } else {
    shouldSkipImmediateSync = true;
    Sentry.captureException(existingConsentsResult.reason, {
      level: "warning",
      tags: {
        domain: "sync",
        stage: "consents-pre-sync-check",
      },
      extra: {
        userId: dbUser.id,
      },
    });
    console.warn(
      "Failed to fetch existing consents for transition detection. Immediate sync will be skipped.",
      { userId: dbUser.id }
    );
  }

  const authorizedTransitionIds = shouldSkipImmediateSync
    ? []
    : apiConsents
        .filter(
          consent =>
            consent.status === ConsentStatus.AUTHORISED &&
            existingConsentStatusById.get(consent.id) !==
              ConsentStatus.AUTHORISED
        )
        .map(consent => consent.id);

  // Process each consent
  let results;
  try {
    results = await Promise.all(
      apiConsents.map(async apiConsent => {
        try {
          const data = {
            status: apiConsent.status,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
            permissions: apiConsent.permissions,
            creationDateTime: new Date(apiConsent.creationDateTime),
            expirationDateTime: apiConsent.expirationDateTime
              ? new Date(apiConsent.expirationDateTime)
              : null,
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
      })
    );
  } catch (error) {
    console.error("Error processing consents:", error);
    return new NextResponse("Error processing consents", { status: 500 });
  }

  // Filter results and prepare response
  try {
    if (shouldSkipImmediateSync) {
      console.info(
        "Skipping immediate sync orchestration after consent transition detection pre-check failed.",
        {
          userId: dbUser.id,
        }
      );
    } else if (authorizedTransitionIds.length > 0) {
      const consentIdsSample = authorizedTransitionIds.slice(
        0,
        MAX_CONSENT_REPLAY_SAMPLE_SIZE
      );
      console.info("Detected authorised consent transition(s)", {
        userId: dbUser.id,
        count: authorizedTransitionIds.length,
        consentIdsSample,
      });

      try {
        const enqueueResult = await enqueueSyncJob({
          userId: dbUser.id,
          trigger: SyncTrigger.CLIENT,
        });
        if (
          !enqueueResult.enqueued &&
          (enqueueResult.status === SyncJobStatus.RUNNING ||
            enqueueResult.status === SyncJobStatus.PENDING)
        ) {
          const replayRequested = await requestConsentReplayOnActiveJob({
            jobId: enqueueResult.jobId,
            userId: dbUser.id,
            transitionCount: authorizedTransitionIds.length,
            consentIdsSample,
          });

          if (replayRequested) {
            console.info("Requested consent replay on active sync job", {
              userId: dbUser.id,
              jobId: enqueueResult.jobId,
              count: authorizedTransitionIds.length,
              consentIdsSample,
            });
          }
        }
      } catch (error) {
        Sentry.captureException(error, {
          level: "warning",
          tags: {
            domain: "sync",
            stage: "consents-post-enqueue",
            reason: "consent_authorized_transition",
            trigger: SyncTrigger.CLIENT,
          },
          extra: {
            userId: dbUser.id,
            consentTransitionCount: authorizedTransitionIds.length,
          },
        });
        console.warn(
          "Failed best-effort sync orchestration after consent authorization transition.",
          {
            userId: dbUser.id,
            consentTransitionCount: authorizedTransitionIds.length,
            consentIdsSample,
          }
        );
      }
    }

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
