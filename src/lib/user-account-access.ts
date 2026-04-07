import { ConsentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type AccountAccessWithRelations = {
  accountId: string;
  consentId: string;
  userId: string;
  account: {
    id: string;
    accountId: string;
    brandName: string | null;
    type: string;
    compeCode: string;
    availableAmount: number;
    blockedAmount: number;
    automaticallyInvestedAmount: number;
    availableAmountCurrency: string;
    balanceUpdateDateTime: Date | null;
    branchCode: string;
    number: string;
    checkDigit: string;
    lastTransactionUpdate: Date | null;
    lastTransactionSync: Date | null;
  };
  consent: {
    consentId: string;
    status: ConsentStatus | null;
    statusUpdateDateTime: Date | null;
    organizationName: string | null;
    organizationLogo: string | null;
  };
};

export async function resolveUserAccountAccessByClerkId(
  clerkUserId: string,
  accountId: string
) {
  const user = await prisma.user.findUnique({
    where: { clerkId: clerkUserId },
    select: { id: true },
  });

  if (!user) {
    return {
      user: null,
      accountAccess: null as AccountAccessWithRelations | null,
    };
  }

  const accountAccess = await prisma.userAccountAccess.findUnique({
    where: {
      userId_accountId: {
        userId: user.id,
        accountId,
      },
    },
    include: {
      account: true,
      consent: {
        select: {
          consentId: true,
          status: true,
          statusUpdateDateTime: true,
          organizationName: true,
          organizationLogo: true,
        },
      },
    },
  });

  if (
    !accountAccess ||
    accountAccess.consent.status !== ConsentStatus.AUTHORISED
  ) {
    return { user, accountAccess: null };
  }

  return { user, accountAccess };
}

type UpsertUserAccountAccessInput = {
  userId: string;
  accountId: string;
  consentId: string;
  // Must come from a fresh source-of-truth read for this consent (DB/API) in the
  // current sync step; stale caller-provided status can select the wrong winner.
  consentStatus?: ConsentStatus | null;
  consentStatusUpdatedAt?: Date | null;
  stage: string;
};

export type UserAccountAccessConsentCandidate = {
  consentId: string;
  consentStatus?: ConsentStatus | null;
  consentStatusUpdatedAt?: Date | null;
};

export function shouldReplaceUserAccountAccessConsent({
  existing,
  incoming,
}: {
  existing: UserAccountAccessConsentCandidate;
  incoming: UserAccountAccessConsentCandidate;
}) {
  if (existing.consentId === incoming.consentId) {
    return false;
  }

  const incomingIsAuthorised =
    incoming.consentStatus === ConsentStatus.AUTHORISED;
  const existingIsAuthorised =
    existing.consentStatus === ConsentStatus.AUTHORISED;

  // Prefer AUTHORISED consents over non-authorised ones, even if they're older.
  // This prevents the access link from getting stuck on a rejected/revoked consent and
  // breaking account visibility + downstream token usage.
  if (existingIsAuthorised && !incomingIsAuthorised) {
    return false;
  }

  if (!existingIsAuthorised && incomingIsAuthorised) {
    return true;
  }

  const incomingUpdatedAt =
    incoming.consentStatusUpdatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const existingUpdatedAt =
    existing.consentStatusUpdatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;

  // Keep existing on tie so two "equal recency" consents don't cause flip-flopping.
  return incomingUpdatedAt > existingUpdatedAt;
}

function isPrismaUniqueConstraintError(
  error: unknown
): error is { code: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    (error as { code: string }).code === "P2002"
  );
}

export async function upsertUserAccountAccessByRecency({
  userId,
  accountId,
  consentId,
  consentStatus,
  consentStatusUpdatedAt,
  stage,
}: UpsertUserAccountAccessInput) {
  const includeConsent = {
    consent: {
      select: {
        consentId: true,
        status: true,
        statusUpdateDateTime: true,
        organizationName: true,
        organizationLogo: true,
      },
    },
  } as const;

  let existing = await prisma.userAccountAccess.findUnique({
    where: {
      userId_accountId: {
        userId,
        accountId,
      },
    },
    include: includeConsent,
  });

  if (!existing) {
    try {
      const created = await prisma.userAccountAccess.create({
        data: { userId, accountId, consentId },
        include: includeConsent,
      });

      console.info(`[${stage}] Created user account access`, {
        userId,
        accountId,
        consentId,
      });

      return created;
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        existing = await prisma.userAccountAccess.findUnique({
          where: {
            userId_accountId: {
              userId,
              accountId,
            },
          },
          include: includeConsent,
        });

        if (!existing) {
          throw error;
        }
      } else {
        throw error;
      }
    }
  }

  if (existing.consentId === consentId) {
    return existing;
  }

  const shouldReplace = shouldReplaceUserAccountAccessConsent({
    existing: {
      consentId: existing.consentId,
      consentStatus: existing.consent.status,
      consentStatusUpdatedAt: existing.consent.statusUpdateDateTime,
    },
    incoming: {
      consentId,
      consentStatus,
      consentStatusUpdatedAt,
    },
  });

  if (!shouldReplace) {
    return existing;
  }

  const updated = await prisma.userAccountAccess.update({
    where: {
      userId_accountId: {
        userId,
        accountId,
      },
    },
    data: { consentId },
    include: includeConsent,
  });

  console.info(`[${stage}] Replaced account access consent`, {
    userId,
    accountId,
    previousConsentId: existing.consentId,
    consentId,
  });

  return updated;
}
