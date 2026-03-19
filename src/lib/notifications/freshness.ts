import { subDays } from "date-fns";

export const WEEKLY_DIGEST_FRESHNESS_DAYS = 6 as const;

export type WeeklyDigestSyncRecord = {
  lastTransactionSync: Date | null;
};

export type WeeklyDigestFreshnessInput = {
  accounts: ReadonlyArray<WeeklyDigestSyncRecord>;
  creditCards: ReadonlyArray<WeeklyDigestSyncRecord>;
  now?: Date;
  freshnessDays?: number;
};

export type WeeklyDigestFreshnessEvaluation = {
  status: "fresh" | "stale";
  latestTransactionSyncAt: Date | null;
  freshnessDays: number;
  freshnessCutoffAt: Date;
};

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function getLatestTransactionSyncAt(
  records: ReadonlyArray<WeeklyDigestSyncRecord>
): Date | null {
  let latestTransactionSyncAt: Date | null = null;

  for (const record of records) {
    if (!record.lastTransactionSync) {
      continue;
    }

    if (
      !latestTransactionSyncAt ||
      record.lastTransactionSync.getTime() > latestTransactionSyncAt.getTime()
    ) {
      latestTransactionSyncAt = record.lastTransactionSync;
    }
  }

  return latestTransactionSyncAt;
}

export function evaluateWeeklyDigestFreshness(
  params: WeeklyDigestFreshnessInput
): WeeklyDigestFreshnessEvaluation {
  const freshnessDays = params.freshnessDays ?? WEEKLY_DIGEST_FRESHNESS_DAYS;
  const nowUtcDay = startOfUtcDay(params.now ?? new Date());
  const freshnessCutoffAt = subDays(nowUtcDay, freshnessDays);
  const latestAccountSyncAt = getLatestTransactionSyncAt(params.accounts);
  const latestCreditCardSyncAt = getLatestTransactionSyncAt(params.creditCards);
  const latestTransactionSyncAt =
    !latestAccountSyncAt ||
    (latestCreditCardSyncAt &&
      latestCreditCardSyncAt.getTime() > latestAccountSyncAt.getTime())
      ? latestCreditCardSyncAt
      : latestAccountSyncAt;

  if (!latestTransactionSyncAt) {
    return {
      status: "stale",
      latestTransactionSyncAt: null,
      freshnessDays,
      freshnessCutoffAt,
    };
  }

  return {
    status:
      startOfUtcDay(latestTransactionSyncAt).getTime() >
      freshnessCutoffAt.getTime()
        ? "fresh"
        : "stale",
    latestTransactionSyncAt,
    freshnessDays,
    freshnessCutoffAt,
  };
}
