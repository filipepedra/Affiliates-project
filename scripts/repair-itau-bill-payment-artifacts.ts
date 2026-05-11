import * as Sentry from "@sentry/nextjs";
import { Prisma, SnapshotGranularity } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { identifyBillPayment } from "../src/lib/bill-payment-identifier";
import { enqueueFinancialSnapshotRebuildNonFatal } from "../src/lib/financial-snapshot/build-snapshot-triggers";

type Args = {
  apply: boolean;
  yes: boolean;
  user?: string;
  allItauUsers: boolean;
};

type RepairCandidate = {
  id: string;
  userId: string;
  sourceType: "account" | "credit_card";
  transactionId: string;
  transactionName: string;
  amount: number;
  currency: string;
  transactionDate: Date;
  transactionDateTime: Date;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionType: string | null;
  paymentType: string | null;
  payeeMcc: number | null;
  chargeNumber: number | null;
  chargeIdentificator: number | null;
  otherCreditsType: string | null;
  feeType: string | null;
  isInstallment: boolean;
  accountId: string | null;
  bankName: string | null;
  sameHolder: boolean;
  partiePersonType: string | null;
  partieCnpjCpf: string | null;
  monthYear: string;
  dayOfWeek: number;
  amountAbs: number;
};

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, yes: false, allItauUsers: false };
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index];
    if (value === "--apply") {
      args.apply = true;
    } else if (value === "--yes") {
      args.yes = true;
    } else if (value === "--all-itau-users") {
      args.allItauUsers = true;
    } else if (value === "--user") {
      args.user = argv[index + 1];
      index++;
    }
  }
  return args;
}

async function resolveUser(userArg?: string) {
  if (!userArg) return null;

  const user = await prisma.user.findFirst({
    where: { OR: [{ id: userArg }, { email: userArg }] },
    select: { id: true, email: true },
  });
  if (!user) {
    throw new Error(`User not found: ${userArg}`);
  }
  return user;
}

function validateTarget(args: Args) {
  if (args.apply && !args.yes) {
    throw new Error(
      "Refusing to apply repair without --yes. Run dry-run first, then add --apply --yes."
    );
  }
  if (args.user && args.allItauUsers) {
    throw new Error(
      "Use either --user <email-or-user-id> or --all-itau-users, not both."
    );
  }
  if (!args.user && !args.allItauUsers) {
    throw new Error(
      "Missing target. Use --user <email-or-user-id> or --all-itau-users."
    );
  }
}

function userFilter(userId?: string) {
  if (!userId) return Prisma.empty;
  return Prisma.sql`AND ut."userId" = ${userId}`;
}

async function fetchCandidates(userId?: string) {
  return prisma.$queryRaw<RepairCandidate[]>`
    SELECT
      ut.id,
      ut."userId",
      ut."sourceType",
      ut."transactionId",
      ut."transactionName",
      ut.amount,
      ut.currency,
      ut."transactionDate",
      ut."transactionDateTime",
      ut."creditDebitType",
      ut."transactionType",
      ut."paymentType",
      ut."payeeMcc",
      ut."chargeNumber",
      ut."chargeIdentificator",
      ut."otherCreditsType",
      ut."feeType",
      ut."isInstallment",
      ut."accountId",
      COALESCE(c."organizationName", cc."brandName", ut."bankName") AS "bankName",
      ut."sameHolder",
      ut."partiePersonType",
      ut."partieCnpjCpf",
      ut."monthYear",
      ut."dayOfWeek",
      ut."amountAbs"
    FROM "UnifiedTransactions" ut
    INNER JOIN "CreditCardTransaction" cct
      ON cct."userId" = ut."userId"
      AND cct."transactionId" = ut."transactionId"
    INNER JOIN "CreditCard" cc
      ON cc.id = cct."creditCardId"
      AND cc."userId" = cct."userId"
    INNER JOIN "Consent" c
      ON c."consentId" = cc."consentId"
    WHERE ut."sourceType" = 'credit_card'
      AND ut."isBillPayment" = false
      AND ut."creditDebitType" = 'CREDITO'
      AND (
        c."organizationName" ILIKE '%Itau%'
        OR c."organizationName" ILIKE '%Itaú%'
        OR cc."brandName" ILIKE '%Itau%'
        OR cc."brandName" ILIKE '%Itaú%'
      )
      AND (
        ut."transactionName" ILIKE '%fatura%'
        OR ut."transactionName" ILIKE '%pgto%'
        OR ut."transactionName" ILIKE '%pagamento%'
        OR ut."transactionName" ILIKE '%itaucard%'
      )
      ${userFilter(userId)}

    UNION ALL

    SELECT
      ut.id,
      ut."userId",
      ut."sourceType",
      ut."transactionId",
      ut."transactionName",
      ut.amount,
      ut.currency,
      ut."transactionDate",
      ut."transactionDateTime",
      ut."creditDebitType",
      ut."transactionType",
      ut."paymentType",
      ut."payeeMcc",
      ut."chargeNumber",
      ut."chargeIdentificator",
      ut."otherCreditsType",
      ut."feeType",
      ut."isInstallment",
      ut."accountId",
      COALESCE(c."organizationName", a."brandName", ut."bankName") AS "bankName",
      ut."sameHolder",
      ut."partiePersonType",
      ut."partieCnpjCpf",
      ut."monthYear",
      ut."dayOfWeek",
      ut."amountAbs"
    FROM "UnifiedTransactions" ut
    INNER JOIN "Transaction" t
      ON t."transactionId" = ut."transactionId"
      AND t."accountId" = ut."accountId"
    INNER JOIN "Account" a
      ON a."accountId" = t."accountId"
    INNER JOIN "UserAccountAccess" uaa
      ON uaa."accountId" = a."accountId"
      AND uaa."userId" = ut."userId"
    INNER JOIN "Consent" c
      ON c."consentId" = uaa."consentId"
    WHERE ut."sourceType" = 'account'
      AND ut."isBillPayment" = false
      AND ut."creditDebitType" = 'DEBITO'
      AND (
        c."organizationName" ILIKE '%Itau%'
        OR c."organizationName" ILIKE '%Itaú%'
        OR a."brandName" ILIKE '%Itau%'
        OR a."brandName" ILIKE '%Itaú%'
      )
      AND (
        ut."transactionName" ILIKE '%cartao%'
        OR ut."transactionName" ILIKE '%cartão%'
        OR ut."transactionName" ILIKE '%fatura%'
        OR ut."transactionName" ILIKE '%itaucard%'
      )
      ${userFilter(userId)}
  `;
}

function groupKey(candidate: RepairCandidate) {
  return [
    candidate.userId,
    candidate.monthYear,
    candidate.sourceType,
    candidate.creditDebitType,
  ].join("|");
}

function summarizeCandidates(candidates: RepairCandidate[]) {
  const groups = new Map<
    string,
    {
      userId: string;
      monthYear: string;
      sourceType: string;
      creditDebitType: string;
      count: number;
      totalAbsoluteAmount: number;
    }
  >();

  for (const candidate of candidates) {
    const key = groupKey(candidate);
    const existing = groups.get(key) ?? {
      userId: candidate.userId,
      monthYear: candidate.monthYear,
      sourceType: candidate.sourceType,
      creditDebitType: candidate.creditDebitType,
      count: 0,
      totalAbsoluteAmount: 0,
    };
    existing.count += 1;
    existing.totalAbsoluteAmount += Math.abs(candidate.amountAbs);
    groups.set(key, existing);
  }

  return Array.from(groups.values())
    .map(group => ({
      ...group,
      totalAbsoluteAmount: Number(group.totalAbsoluteAmount.toFixed(2)),
    }))
    .sort(
      (left, right) =>
        [
          left.userId.localeCompare(right.userId),
          left.monthYear.localeCompare(right.monthYear),
          left.sourceType.localeCompare(right.sourceType),
          left.creditDebitType.localeCompare(right.creditDebitType),
        ].find(result => result !== 0) ?? 0
    );
}

async function updateInChunks(ids: string[]) {
  let updated = 0;
  const chunkSize = 500;
  for (let index = 0; index < ids.length; index += chunkSize) {
    const chunk = ids.slice(index, index + chunkSize);
    const result = await prisma.unifiedTransactions.updateMany({
      where: { id: { in: chunk }, isBillPayment: false },
      data: { isBillPayment: true },
    });
    updated += result.count;
  }
  return updated;
}

async function requestSnapshotRebuilds(candidates: RepairCandidate[]) {
  const monthsByUser = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    const months = monthsByUser.get(candidate.userId) ?? new Set<string>();
    months.add(candidate.monthYear);
    monthsByUser.set(candidate.userId, months);
  }

  let requested = 0;
  for (const [userId, months] of monthsByUser) {
    const existingSnapshots = await prisma.userFinancialSnapshot.findMany({
      where: {
        userId,
        granularity: SnapshotGranularity.MONTH,
        periodKey: { in: Array.from(months) },
      },
      select: { periodKey: true },
    });

    for (const snapshot of existingSnapshots) {
      const enqueued = await enqueueFinancialSnapshotRebuildNonFatal(
        {
          userId,
          reason: "manual_backfill",
          targetPeriods: [
            {
              granularity: SnapshotGranularity.MONTH,
              periodKey: snapshot.periodKey,
            },
          ],
        },
        { stage: "repair-itau-bill-payment-artifacts" }
      );
      if (enqueued) requested++;
    }
  }

  return requested;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  validateTarget(args);

  const user = await resolveUser(args.user);
  const candidatesSeen = await fetchCandidates(user?.id);
  const confirmedCandidates = candidatesSeen.filter(candidate =>
    identifyBillPayment(
      {
        ...candidate,
        isBillPayment: false,
      },
      { providerScope: "itau" }
    )
  );
  const skippedAmbiguous = candidatesSeen.length - confirmedCandidates.length;
  const affectedUsers = Array.from(
    new Set(confirmedCandidates.map(candidate => candidate.userId))
  ).sort();
  const affectedMonths = Array.from(
    new Set(confirmedCandidates.map(candidate => candidate.monthYear))
  ).sort();

  let rowsUpdated = 0;
  let snapshotRebuildsRequested = 0;
  if (args.apply) {
    rowsUpdated = await updateInChunks(
      confirmedCandidates.map(candidate => candidate.id)
    );
    snapshotRebuildsRequested =
      rowsUpdated > 0 ? await requestSnapshotRebuilds(confirmedCandidates) : 0;
  }

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "apply" : "dry_run",
        target: args.allItauUsers ? "all_itau_users" : "single_user",
        userId: user?.id ?? null,
        email: user?.email ?? null,
        candidatesSeen: candidatesSeen.length,
        rowsUpdated,
        affectedUsers,
        affectedMonths,
        skippedAmbiguous,
        snapshotRebuildsRequested,
        groupedCandidates: summarizeCandidates(confirmedCandidates),
      },
      null,
      2
    )
  );
}

main()
  .catch(error => {
    Sentry.captureException(error, {
      level: "fatal",
      tags: {
        domain: "bill_payment_detection",
        provider_scope: "itau",
        stage: "repair",
      },
    });
    console.error("repair_itau_bill_payment_artifacts_failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
