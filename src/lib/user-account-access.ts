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

export async function upsertUserAccountAccessByRecency({
  userId,
  accountId,
  consentId,
  consentStatus,
  consentStatusUpdatedAt,
  stage,
}: UpsertUserAccountAccessInput) {
  const existing = await prisma.userAccountAccess.findUnique({
    where: {
      userId_accountId: {
        userId,
        accountId,
      },
    },
    include: {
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

  if (!existing) {
    const created = await prisma.userAccountAccess.create({
      data: { userId, accountId, consentId },
      include: {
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

    console.info(`[${stage}] Created user account access`, {
      userId,
      accountId,
      consentId,
    });

    return created;
  }

  if (existing.consentId === consentId) {
    return existing;
  }

  const incomingIsAuthorised = consentStatus === ConsentStatus.AUTHORISED;
  const existingIsAuthorised =
    existing.consent.status === ConsentStatus.AUTHORISED;
  const shouldPreferIncomingByStatus =
    !existingIsAuthorised && incomingIsAuthorised;

  // Prefer AUTHORISED consents over non-authorised ones, even if they're older.
  // This prevents the access link from getting stuck on a rejected/revoked consent and
  // breaking account visibility + downstream token usage.
  if (existingIsAuthorised && !incomingIsAuthorised) {
    return existing;
  }

  if (!shouldPreferIncomingByStatus) {
    const incomingUpdatedAt =
      consentStatusUpdatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const existingUpdatedAt =
      existing.consent.statusUpdateDateTime?.getTime() ??
      Number.NEGATIVE_INFINITY;

    // Keep existing on tie so two "equal recency" consents don't cause flip-flopping.
    if (incomingUpdatedAt <= existingUpdatedAt) {
      return existing;
    }
  }

  const updated = await prisma.userAccountAccess.update({
    where: {
      userId_accountId: {
        userId,
        accountId,
      },
    },
    data: { consentId },
    include: {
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

  console.info(`[${stage}] Replaced account access consent`, {
    userId,
    accountId,
    previousConsentId: existing.consentId,
    consentId,
  });

  return updated;
}
