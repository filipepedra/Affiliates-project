import * as Sentry from "@sentry/nextjs";
import { Prisma, SnapshotGranularity } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import {
  buildItauAccountProviderDedupeKey,
  isItauAccountProvider,
  mergeProviderTransactionIds,
  preferItauAccountAliasData,
  shouldMergeItauAccountAlias,
} from "../src/open-finance/account-transaction-dedupe";
import { enqueueFinancialSnapshotRebuildNonFatal } from "../src/lib/financial-snapshot/build-snapshot-triggers";

type Args = {
  apply: boolean;
  yes: boolean;
  user?: string;
  allItauUsers: boolean;
};

type AccountTransaction = Prisma.TransactionGetPayload<{
  include: {
    account: {
      include: {
        _count: { select: { userAccesses: true } };
        userAccesses: {
          include: {
            consent: { select: { organizationName: true } };
          };
        };
      };
    };
  };
}>;

type UserTarget = { id: string; email: string | null };

type DuplicatePair = {
  canonical: AccountTransaction;
  duplicate: AccountTransaction;
  providerName: string | null;
  providerDedupeKey: string;
};

const ACCOUNT_ALIAS_WINDOW_MS = 48 * 60 * 60 * 1000;

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, yes: false, allItauUsers: false };
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index];
    if (value === "--apply") args.apply = true;
    else if (value === "--yes") args.yes = true;
    else if (value === "--all-itau-users") args.allItauUsers = true;
    else if (value === "--user") {
      args.user = argv[index + 1];
      index++;
    }
  }
  return args;
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}`;
}

async function resolveTargets(args: Args): Promise<UserTarget[]> {
  if (args.user && args.allItauUsers) {
    throw new Error(
      "Use either --user <email-or-user-id> or --all-itau-users, not both."
    );
  }

  if (args.user) {
    const user = await prisma.user.findFirst({
      where: { OR: [{ id: args.user }, { email: args.user }] },
      select: { id: true, email: true },
    });
    if (!user) throw new Error(`User not found: ${args.user}`);
    return [user];
  }

  if (args.allItauUsers) {
    const accesses = await prisma.userAccountAccess.findMany({
      where: {
        OR: [
          {
            consent: {
              organizationName: { contains: "Itau", mode: "insensitive" },
            },
          },
          {
            consent: {
              organizationName: { contains: "Itaú", mode: "insensitive" },
            },
          },
          { account: { brandName: { contains: "Itau", mode: "insensitive" } } },
          { account: { brandName: { contains: "Itaú", mode: "insensitive" } } },
        ],
      },
      select: { userId: true, user: { select: { id: true, email: true } } },
      distinct: ["userId"],
    });
    return accesses.map(access => access.user);
  }

  throw new Error(
    "Missing target. Use --user <email-or-user-id> or --all-itau-users."
  );
}

function providerNameForUser(row: AccountTransaction, userId: string) {
  const access = row.account.userAccesses.find(item => item.userId === userId);
  return access?.consent.organizationName ?? row.account.brandName ?? null;
}

function pickCanonical(left: AccountTransaction, right: AccountTransaction) {
  if (left.createdAt.getTime() !== right.createdAt.getTime()) {
    return left.createdAt < right.createdAt
      ? { canonical: left, duplicate: right }
      : { canonical: right, duplicate: left };
  }
  return left.transactionId < right.transactionId
    ? { canonical: left, duplicate: right }
    : { canonical: right, duplicate: left };
}

function findDuplicatePairs(rows: AccountTransaction[], userId: string) {
  const pairs: DuplicatePair[] = [];
  const usedRowIds = new Set<string>();

  for (let leftIndex = 0; leftIndex < rows.length; leftIndex++) {
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < rows.length;
      rightIndex++
    ) {
      const left = rows[leftIndex];
      const right = rows[rightIndex];
      if (!left || !right) continue;
      if (
        right.transactionDateTime.getTime() -
          left.transactionDateTime.getTime() >
        ACCOUNT_ALIAS_WINDOW_MS
      ) {
        break;
      }
      if (usedRowIds.has(left.id) || usedRowIds.has(right.id)) {
        continue;
      }

      const providerName = providerNameForUser(left, userId);
      if (!isItauAccountProvider(providerName)) continue;
      if (
        !shouldMergeItauAccountAlias({
          providerName,
          existing: left,
          incoming: right,
        })
      ) {
        continue;
      }

      const { canonical, duplicate } = pickCanonical(left, right);
      const providerDedupeKey = buildItauAccountProviderDedupeKey(
        canonical,
        canonical.transactionDateTime < duplicate.transactionDateTime
          ? canonical.transactionDateTime
          : duplicate.transactionDateTime
      );
      pairs.push({ canonical, duplicate, providerName, providerDedupeKey });
      usedRowIds.add(canonical.id);
      usedRowIds.add(duplicate.id);
    }
  }

  return pairs;
}

async function processUser(user: UserTarget, apply: boolean) {
  const rows = await prisma.transaction.findMany({
    where: {
      account: {
        userAccesses: {
          some: { userId: user.id },
        },
      },
      completedAuthorisedPaymentType: {
        in: ["TRANSACAO_PROCESSANDO", "TRANSACAO_EFETIVADA"],
      },
    },
    include: {
      account: {
        include: {
          _count: { select: { userAccesses: true } },
          userAccesses: {
            include: { consent: { select: { organizationName: true } } },
          },
        },
      },
    },
    orderBy: [{ transactionDateTime: "asc" }, { createdAt: "asc" }],
  });

  const pairs = findDuplicatePairs(rows, user.id);
  const duplicateTransactionIds = pairs.flatMap(pair => [
    pair.canonical.transactionId,
    pair.duplicate.transactionId,
  ]);
  const unifiedRows = await prisma.unifiedTransactions.findMany({
    where: {
      userId: user.id,
      sourceType: "account",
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

  let removableTransactionRows = 0;
  let removableUnifiedRows = 0;
  let skippedForManualHandling = 0;
  let categoryMoved = 0;
  let duplicateAmount = 0;
  let skippedSharedAccounts = 0;
  const affectedMonths = new Set<string>();

  for (const pair of pairs) {
    const canonicalUnified = unifiedByTransactionId.get(
      pair.canonical.transactionId
    );
    const duplicateUnified = unifiedByTransactionId.get(
      pair.duplicate.transactionId
    );
    const hasSplitOrSettlement = Boolean(
      duplicateUnified?.transactionSplits.length ||
      duplicateUnified?.splitSettlement
    );

    affectedMonths.add(monthKey(pair.duplicate.transactionDateTime));
    duplicateAmount += Math.abs(pair.duplicate.amount);

    if (
      pair.canonical.account._count.userAccesses > 1 ||
      pair.duplicate.account._count.userAccesses > 1
    ) {
      skippedSharedAccounts++;
      continue;
    }

    const providerTransactionIds = mergeProviderTransactionIds(
      pair.canonical.providerTransactionIds.length > 0
        ? pair.canonical.providerTransactionIds
        : [pair.canonical.transactionId],
      pair.duplicate.transactionId
    );
    const mergedData = preferItauAccountAliasData(
      pair.canonical,
      pair.duplicate
    );

    const canonicalUpdateData = {
      completedAuthorisedPaymentType: mergedData.completedAuthorisedPaymentType,
      creditDebitType: mergedData.creditDebitType,
      transactionName: mergedData.transactionName,
      type: mergedData.type,
      amount: mergedData.amount,
      currency: mergedData.currency,
      transactionDateTime: mergedData.transactionDateTime,
      partieCnpjCpf: mergedData.partieCnpjCpf,
      partiePersonType: mergedData.partiePersonType,
      partieCompeCode: mergedData.partieCompeCode,
      partieBranchCode: mergedData.partieBranchCode,
      partieNumber: mergedData.partieNumber,
      partieCheckDigit: mergedData.partieCheckDigit,
      providerDedupeKey: pair.providerDedupeKey,
      providerTransactionIds,
    };

    if (hasSplitOrSettlement) {
      skippedForManualHandling++;
      continue;
    }

    if (apply) {
      await prisma.$transaction(async tx => {
        await tx.transaction.update({
          where: { id: pair.canonical.id },
          data: canonicalUpdateData,
        });

        if (
          canonicalUnified &&
          duplicateUnified?.category &&
          !canonicalUnified.category
        ) {
          await tx.unifiedTransactions.update({
            where: { id: canonicalUnified.id },
            data: { category: duplicateUnified.category },
          });
        }

        if (duplicateUnified) {
          await tx.unifiedTransactions.delete({
            where: { id: duplicateUnified.id },
          });
        }

        await tx.transaction.delete({ where: { id: pair.duplicate.id } });
      });
    }

    if (
      duplicateUnified?.category &&
      canonicalUnified &&
      !canonicalUnified.category
    ) {
      categoryMoved++;
    }

    if (duplicateUnified) {
      removableUnifiedRows++;
    }

    removableTransactionRows++;
  }

  let snapshotRebuildsRequested = 0;
  if (apply && affectedMonths.size > 0) {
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
        { stage: "repair-itau-account-transaction-aliases" }
      );
      if (requested) snapshotRebuildsRequested++;
    }
  }

  return {
    userId: user.id,
    scannedRows: rows.length,
    duplicateGroups: pairs.length,
    removableTransactionRows,
    removableUnifiedRows,
    duplicateAmount: Number(duplicateAmount.toFixed(2)),
    categoryMoved,
    skippedForManualHandling,
    skippedSharedAccounts,
    affectedMonths: Array.from(affectedMonths).sort(),
    snapshotRebuildsRequested,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.apply && !args.yes) {
    throw new Error(
      "Refusing to apply destructive repair without --yes. Run dry-run first, then add --apply --yes."
    );
  }

  const targets = await resolveTargets(args);
  const users = [];
  for (const target of targets) {
    users.push(await processUser(target, args.apply));
  }

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "apply" : "dry_run",
        target: args.allItauUsers ? "all_itau_users" : "single_user",
        users,
        totals: {
          users: users.length,
          duplicateGroups: users.reduce(
            (sum, user) => sum + user.duplicateGroups,
            0
          ),
          removableTransactionRows: users.reduce(
            (sum, user) => sum + user.removableTransactionRows,
            0
          ),
          removableUnifiedRows: users.reduce(
            (sum, user) => sum + user.removableUnifiedRows,
            0
          ),
          duplicateAmount: Number(
            users
              .reduce((sum, user) => sum + user.duplicateAmount, 0)
              .toFixed(2)
          ),
          skippedForManualHandling: users.reduce(
            (sum, user) => sum + user.skippedForManualHandling,
            0
          ),
          skippedSharedAccounts: users.reduce(
            (sum, user) => sum + user.skippedSharedAccounts,
            0
          ),
        },
      },
      null,
      2
    )
  );
}

if (require.main === module) {
  main()
    .catch(error => {
      Sentry.captureException(error, {
        level: "fatal",
        tags: { stage: "repair_itau_account_transaction_aliases" },
      });
      console.error("repair_itau_account_transaction_aliases_failed", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

export { findDuplicatePairs, pickCanonical };
