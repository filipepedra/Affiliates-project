import * as Sentry from "@sentry/nextjs";
import { Prisma, SnapshotGranularity } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import {
  buildCreditCardProviderDedupeKey,
  isItauProvider,
  mergeProviderTransactionIds,
} from "../src/open-finance/credit-card-transaction-dedupe";
import { enqueueFinancialSnapshotRebuildNonFatal } from "../src/lib/financial-snapshot/build-snapshot-triggers";

type Args = {
  apply: boolean;
  yes: boolean;
  user?: string;
};

type CardTransaction = Prisma.CreditCardTransactionGetPayload<{
  include: {
    creditCard: {
      include: {
        consent: { select: { organizationName: true } };
      };
    };
  };
}>;

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, yes: false };
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index];
    if (value === "--apply") {
      args.apply = true;
    } else if (value === "--yes") {
      args.yes = true;
    } else if (value === "--user") {
      args.user = argv[index + 1];
      index++;
    }
  }
  return args;
}

function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}`;
}

function naturalDuplicateKey(tx: CardTransaction, providerDedupeKey: string) {
  return [
    tx.userId,
    tx.creditCardAccountId,
    providerDedupeKey,
    tx.transactionDateTime.toISOString(),
    tx.amount.toFixed(2),
    tx.creditDebitType,
    normalizeName(tx.transactionName),
  ].join("|");
}

function pickCanonical(rows: CardTransaction[]) {
  return [...rows].sort((left, right) => {
    const leftHasBill = Boolean(left.billId || left.creditCardBillId);
    const rightHasBill = Boolean(right.billId || right.creditCardBillId);
    if (leftHasBill !== rightHasBill) return leftHasBill ? -1 : 1;
    return left.createdAt.getTime() - right.createdAt.getTime();
  })[0];
}

async function resolveUser(userArg?: string) {
  if (!userArg) {
    throw new Error("Missing --user <email-or-user-id>");
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ id: userArg }, { email: userArg }] },
    select: { id: true, email: true },
  });
  if (!user) {
    throw new Error(`User not found: ${userArg}`);
  }
  return user;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.apply && !args.yes) {
    throw new Error(
      "Refusing to apply destructive repair without --yes. Run dry-run first, then add --apply --yes."
    );
  }
  const user = await resolveUser(args.user);

  const rows = await prisma.creditCardTransaction.findMany({
    where: { userId: user.id },
    include: {
      creditCard: {
        include: {
          consent: { select: { organizationName: true } },
        },
      },
    },
    orderBy: [{ transactionDateTime: "asc" }, { createdAt: "asc" }],
  });

  const itauRows = rows.filter(row =>
    isItauProvider(
      row.creditCard.consent.organizationName ?? row.creditCard.brandName
    )
  );

  const duplicateGroups = new Map<string, CardTransaction[]>();
  const dedupeInfoByRowId = new Map<
    string,
    { providerDedupeKey: string; providerTransactionIds: string[] }
  >();
  let dedupeKeysBackfilled = 0;
  let providerIdsBackfilled = 0;

  for (const row of itauRows) {
    const providerName =
      row.creditCard.consent.organizationName ?? row.creditCard.brandName;
    const providerDedupeKey = buildCreditCardProviderDedupeKey({
      transactionId: row.transactionId,
      providerName,
    });
    const providerTransactionIds =
      row.providerTransactionIds && row.providerTransactionIds.length > 0
        ? row.providerTransactionIds
        : [row.transactionId];
    dedupeInfoByRowId.set(row.id, {
      providerDedupeKey,
      providerTransactionIds,
    });

    if (
      row.providerDedupeKey !== providerDedupeKey ||
      providerTransactionIds.length !==
        (row.providerTransactionIds ?? []).length
    ) {
      dedupeKeysBackfilled +=
        row.providerDedupeKey === providerDedupeKey ? 0 : 1;
      providerIdsBackfilled +=
        providerTransactionIds.length ===
        (row.providerTransactionIds ?? []).length
          ? 0
          : 1;
    }

    if (providerDedupeKey !== row.transactionId) {
      const key = naturalDuplicateKey(row, providerDedupeKey);
      duplicateGroups.set(key, [...(duplicateGroups.get(key) ?? []), row]);
    }
  }

  const actionableGroups = Array.from(duplicateGroups.values()).filter(
    group => group.length > 1
  );
  const canonicalRowsByGroup = new Map<CardTransaction[], CardTransaction>(
    actionableGroups.map(group => [group, pickCanonical(group)])
  );
  const canonicalIds = new Set(
    Array.from(canonicalRowsByGroup.values()).map(row => row.id)
  );
  const nonCanonicalDuplicateIds = new Set(
    actionableGroups.flatMap(group => {
      const canonical = canonicalRowsByGroup.get(group);
      return group.filter(row => row.id !== canonical?.id).map(row => row.id);
    })
  );

  if (args.apply) {
    for (const row of itauRows) {
      if (canonicalIds.has(row.id) || nonCanonicalDuplicateIds.has(row.id)) {
        continue;
      }
      const dedupeInfo = dedupeInfoByRowId.get(row.id);
      if (!dedupeInfo) continue;
      if (
        row.providerDedupeKey === dedupeInfo.providerDedupeKey &&
        row.providerTransactionIds.length ===
          dedupeInfo.providerTransactionIds.length
      ) {
        continue;
      }
      await prisma.creditCardTransaction.update({
        where: { id: row.id },
        data: dedupeInfo,
      });
    }
  }

  const duplicateTransactionIds = actionableGroups.flatMap(group =>
    group.map(row => row.transactionId)
  );
  const unifiedRows = await prisma.unifiedTransactions.findMany({
    where: {
      userId: user.id,
      sourceType: "credit_card",
      transactionId: { in: duplicateTransactionIds },
    },
    include: {
      transactionSplits: { select: { id: true } },
      splitSettlement: { select: { id: true } },
    },
  });
  const unifiedByTransactionId = new Map(
    unifiedRows.map(row => [row.transactionId, row])
  );

  let removableCreditCardRows = 0;
  let removableUnifiedRows = 0;
  let skippedForManualHandling = 0;
  let categoryMoved = 0;
  let duplicateAmount = 0;
  const affectedMonths = new Set<string>();

  for (const group of actionableGroups) {
    const canonical = canonicalRowsByGroup.get(group);
    if (!canonical) continue;
    const aliases = group.map(row => row.transactionId);
    const canonicalUnified = unifiedByTransactionId.get(
      canonical.transactionId
    );
    const canonicalProviderIds = group.reduce(
      (ids, row) => mergeProviderTransactionIds(ids, row.transactionId),
      canonical.providerTransactionIds?.length
        ? canonical.providerTransactionIds
        : [canonical.transactionId]
    );

    if (args.apply) {
      const canonicalDedupeInfo = dedupeInfoByRowId.get(canonical.id);
      await prisma.creditCardTransaction.update({
        where: { id: canonical.id },
        data: {
          providerDedupeKey:
            canonicalDedupeInfo?.providerDedupeKey ??
            canonical.providerDedupeKey,
          providerTransactionIds: canonicalProviderIds,
        },
      });
    }

    for (const duplicate of group) {
      if (duplicate.id === canonical.id) continue;

      const duplicateUnified = unifiedByTransactionId.get(
        duplicate.transactionId
      );
      const hasSplitOrSettlement = Boolean(
        duplicateUnified?.transactionSplits.length ||
        duplicateUnified?.splitSettlement
      );

      affectedMonths.add(monthKey(duplicate.transactionDateTime));
      duplicateAmount += Math.abs(
        duplicate.brazilianAmount ?? duplicate.amount
      );

      if (hasSplitOrSettlement) {
        skippedForManualHandling++;
        continue;
      }

      if (
        args.apply &&
        canonicalUnified &&
        duplicateUnified?.category &&
        !canonicalUnified.category
      ) {
        await prisma.unifiedTransactions.update({
          where: { id: canonicalUnified.id },
          data: { category: duplicateUnified.category },
        });
        canonicalUnified.category = duplicateUnified.category;
        categoryMoved++;
      }

      if (args.apply && duplicateUnified) {
        await prisma.unifiedTransactions.delete({
          where: { id: duplicateUnified.id },
        });
      }
      if (duplicateUnified) {
        removableUnifiedRows++;
      }

      if (args.apply) {
        await prisma.creditCardTransaction.delete({
          where: { id: duplicate.id },
        });
      }
      removableCreditCardRows++;
    }
  }

  let snapshotRebuildsRequested = 0;
  if (args.apply && affectedMonths.size > 0) {
    const existingSnapshots = await prisma.userFinancialSnapshot.findMany({
      where: {
        userId: user.id,
        granularity: SnapshotGranularity.MONTH,
        periodKey: { in: Array.from(affectedMonths) },
      },
      select: { periodKey: true },
    });
    for (const snapshot of existingSnapshots) {
      const requested = await enqueueFinancialSnapshotRebuildNonFatal(
        {
          userId: user.id,
          reason: "manual_backfill",
          targetPeriods: [
            {
              granularity: SnapshotGranularity.MONTH,
              periodKey: snapshot.periodKey,
            },
          ],
        },
        { stage: "repair-itau-credit-card-duplicates" }
      );
      if (requested) snapshotRebuildsRequested++;
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "apply" : "dry_run",
        userId: user.id,
        email: user.email,
        itauRows: itauRows.length,
        dedupeKeysBackfilled,
        providerIdsBackfilled,
        duplicateGroups: actionableGroups.length,
        removableCreditCardRows,
        removableUnifiedRows,
        duplicateAmount: Number(duplicateAmount.toFixed(2)),
        categoryMoved,
        skippedForManualHandling,
        affectedMonths: Array.from(affectedMonths).sort(),
        snapshotRebuildsRequested,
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
        stage: "repair_itau_credit_card_duplicates",
      },
    });
    console.error("repair_itau_credit_card_duplicates_failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
