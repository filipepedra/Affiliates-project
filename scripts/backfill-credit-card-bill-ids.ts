#!/usr/bin/env tsx

import "./load-env";

import { prisma } from "@/lib/prisma";
import { creditCardsApi } from "@/open-finance/api";
import {
  reconcileCreditCardBillIds,
  type BillIdCandidate,
} from "@/open-finance/credit-card-bill-reconciliation";
import { requireConfirmation } from "./utils/confirm-action";

// API pagination safeguard for this script (distinct from DB update batch sizes).
const DEFAULT_MAX_PAGES = 100;
type BackfillSource = "transactions" | "bills";

const usage = () => {
  console.error(
    "Usage: npm run db:backfill-credit-card-bill-ids -- <user-id-or-email> [--card <creditCardAccountId>] [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--max-pages <number>] [--source <transactions|bills>] [--via-bills] [--dry-run] [--yes]"
  );
  console.error(
    "Example: npm run db:backfill-credit-card-bill-ids -- user@example.com --from 2026-01-01 --max-pages 20"
  );
};

const getFlagValue = (flag: string) => {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
};

const formatDate = (date: Date) => date.toISOString().slice(0, 10);

const parseDateInput = (value: string | null, label: string): Date | null => {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    console.error(`Invalid ${label} date: ${value}. Expected YYYY-MM-DD.`);
    process.exit(1);
  }
  return parsed;
};

const historicalCutoffDate = () => {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - 365);
  return cutoff;
};

async function main(): Promise<void> {
  const userArg = process.argv[2];
  const cardFilter = getFlagValue("--card");
  const fromArg = getFlagValue("--from");
  const toArg = getFlagValue("--to");
  const maxPagesArg = getFlagValue("--max-pages");
  const sourceArg = getFlagValue("--source");
  const legacyMaxBillsArg = getFlagValue("--max-bills");
  const viaBills = process.argv.includes("--via-bills");
  const dryRun = process.argv.includes("--dry-run");
  const assumeYes = process.argv.includes("--yes");

  if (!userArg) {
    usage();
    process.exit(1);
  }

  if (legacyMaxBillsArg) {
    console.error(
      "The --max-bills flag is no longer supported. This backfill now uses /transactions pagination only."
    );
    process.exit(1);
  }

  const source = (
    viaBills ? "bills" : sourceArg ?? "transactions"
  ) as BackfillSource;
  if (!["transactions", "bills"].includes(source)) {
    console.error(
      "Invalid --source value. Use one of: transactions, bills."
    );
    process.exit(1);
  }

  const requestedFrom = parseDateInput(fromArg, "--from");
  const requestedTo = parseDateInput(toArg, "--to") ?? new Date();

  if (requestedFrom && requestedFrom > requestedTo) {
    console.error("--from cannot be after --to.");
    process.exit(1);
  }

  const maxPages = maxPagesArg ? Number(maxPagesArg) : DEFAULT_MAX_PAGES;
  if (Number.isNaN(maxPages) || !Number.isInteger(maxPages) || maxPages < 1) {
    console.error("Invalid --max-pages value. Use a positive integer.");
    process.exit(1);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ id: userArg }, { email: userArg }],
    },
    select: { id: true, email: true, name: true },
  });

  if (!user) {
    console.error("User not found.");
    process.exit(1);
  }

  const cards = await prisma.creditCard.findMany({
    where: {
      userId: user.id,
      ...(cardFilter ? { creditCardAccountId: cardFilter } : {}),
    },
    select: {
      creditCardAccountId: true,
      consentId: true,
    },
  });

  if (cards.length === 0) {
    console.log("No credit cards found for this user.");
    process.exit(0);
  }

  const billsByCard = new Map<string, string[]>();
  const planByCard = new Map<
    string,
    {
      from: Date;
      to: Date;
      nullCountInRange: number;
      skippedBecauseOlderThan365d: number;
      clampedFrom: boolean;
    }
  >();

  for (const card of cards) {
    const billRows = await prisma.creditCardBill.findMany({
      where: { creditCardAccountId: card.creditCardAccountId },
      select: { billId: true },
    });
    billsByCard.set(
      card.creditCardAccountId,
      billRows.map(row => row.billId)
    );

    const earliestNull = await prisma.creditCardTransaction.aggregate({
      where: {
        userId: user.id,
        creditCardAccountId: card.creditCardAccountId,
        billId: null,
      },
      _min: { transactionDateTime: true },
    });

    if (!earliestNull._min.transactionDateTime && !requestedFrom) {
      continue;
    }

    const rawFrom = requestedFrom ?? earliestNull._min.transactionDateTime!;
    const cutoff = historicalCutoffDate();
    const clampedFrom = rawFrom < cutoff;
    const effectiveFrom = clampedFrom ? cutoff : rawFrom;

    const nullCountInRange = await prisma.creditCardTransaction.count({
      where: {
        userId: user.id,
        creditCardAccountId: card.creditCardAccountId,
        billId: null,
        transactionDateTime: {
          gte: new Date(`${formatDate(effectiveFrom)}T00:00:00Z`),
          lte: new Date(`${formatDate(requestedTo)}T23:59:59Z`),
        },
      },
    });

    const skippedBecauseOlderThan365d = clampedFrom
      ? await prisma.creditCardTransaction.count({
          where: {
            userId: user.id,
            creditCardAccountId: card.creditCardAccountId,
            billId: null,
            transactionDateTime: {
              lt: new Date(`${formatDate(effectiveFrom)}T00:00:00Z`),
            },
          },
        })
      : 0;

    planByCard.set(card.creditCardAccountId, {
      from: effectiveFrom,
      to: requestedTo,
      nullCountInRange,
      skippedBecauseOlderThan365d,
      clampedFrom,
    });
  }

  const cardsToProcess = cards.filter(card => {
    const plan = planByCard.get(card.creditCardAccountId);
    return !!plan && plan.nullCountInRange > 0;
  });

  console.log(
    `Found ${cards.length} card(s) for ${user.email ?? user.id}. Eligible cards: ${cardsToProcess.length}.`
  );

  if (dryRun) {
    for (const card of cardsToProcess) {
      const plan = planByCard.get(card.creditCardAccountId)!;
      console.log(
        `[dry-run] card=${card.creditCardAccountId} from=${formatDate(plan.from)} to=${formatDate(plan.to)} nullInRange=${plan.nullCountInRange} skippedOlderThan365d=${plan.skippedBecauseOlderThan365d}`
      );
    }
    console.log("Dry-run enabled; no API calls or updates were made.");
    process.exit(0);
  }

  await requireConfirmation(
    `Confirm billId backfill via /${
      source === "bills" ? "bills/{billId}/transactions" : "transactions"
    } for ${user.email ?? user.id}?`,
    { assumeYes }
  );

  let totalCardsProcessed = 0;
  let totalRequestUnitsFetched = 0;
  let totalTransactionsFetched = 0;
  let totalNullMatchesSeen = 0;
  let totalCandidatesWithBillId = 0;
  let totalCandidatesMissingBillInDb = 0;
  let totalBillIdUpdated = 0;
  let totalPlaceholderUpdated = 0;

  for (const card of cardsToProcess) {
    const plan = planByCard.get(card.creditCardAccountId)!;
    const billIdsInDb = billsByCard.get(card.creditCardAccountId) ?? [];

    const nullTransactions = await prisma.creditCardTransaction.findMany({
      where: {
        userId: user.id,
        creditCardAccountId: card.creditCardAccountId,
        billId: null,
        transactionDateTime: {
          gte: new Date(`${formatDate(plan.from)}T00:00:00Z`),
          lte: new Date(`${formatDate(plan.to)}T23:59:59Z`),
        },
      },
      select: { transactionId: true },
    });

    if (nullTransactions.length === 0) {
      continue;
    }

    const nullIds = new Set(nullTransactions.map(tx => tx.transactionId));
    const candidates: BillIdCandidate[] = [];

    let requestUnits = 0;
    let cardTransactionsFetched = 0;
    let cardNullMatchesSeen = 0;
    let cardCandidatesWithBillId = 0;

    if (source === "transactions") {
      let hasMore = true;
      let nextLink: string | undefined = undefined;

      while (hasMore) {
        if (requestUnits >= maxPages) {
          console.warn(
            `Reached --max-pages=${maxPages} for card ${card.creditCardAccountId}.`
          );
          break;
        }

        requestUnits += 1;
        const searchParams = !nextLink
          ? new URLSearchParams({
              fromBookingDate: formatDate(plan.from),
              toBookingDate: formatDate(plan.to),
            })
          : undefined;

        const response = await creditCardsApi.getAllTransactions(
          card.consentId,
          card.creditCardAccountId,
          searchParams,
          nextLink
        );

        const transactions = response.data ?? [];
        cardTransactionsFetched += transactions.length;

        for (const transaction of transactions) {
          if (!nullIds.has(transaction.transactionId)) {
            continue;
          }

          cardNullMatchesSeen += 1;
          if (!transaction.billId) {
            continue;
          }

          cardCandidatesWithBillId += 1;
          candidates.push({
            transactionId: transaction.transactionId,
            billId: transaction.billId,
          });
        }

        nextLink = response.links?.next;
        hasMore = !!nextLink;
      }
    } else {
      for (const billId of billIdsInDb) {
        requestUnits += 1;
        const billTransactions = await creditCardsApi.getBillTransactions(
          card.consentId,
          card.creditCardAccountId,
          billId
        );

        for (const transaction of billTransactions) {
          const transactionDate = new Date(transaction.transactionDateTime);
          if (
            transactionDate <
              new Date(`${formatDate(plan.from)}T00:00:00Z`) ||
            transactionDate > new Date(`${formatDate(plan.to)}T23:59:59Z`)
          ) {
            continue;
          }

          cardTransactionsFetched += 1;
          if (!nullIds.has(transaction.transactionId)) {
            continue;
          }

          cardNullMatchesSeen += 1;
          if (!transaction.billId) {
            continue;
          }

          cardCandidatesWithBillId += 1;
          candidates.push({
            transactionId: transaction.transactionId,
            billId: transaction.billId,
          });
        }
      }
    }

    totalCardsProcessed += 1;
    totalRequestUnitsFetched += requestUnits;
    totalTransactionsFetched += cardTransactionsFetched;
    totalNullMatchesSeen += cardNullMatchesSeen;
    totalCandidatesWithBillId += cardCandidatesWithBillId;

    const uniqueCandidateBillIds = new Set(
      candidates
        .map(candidate => candidate.billId)
        .filter((billId): billId is string => !!billId)
    );
    const missingBillIdsInDb = Array.from(uniqueCandidateBillIds).filter(
      billId => !billIdsInDb.includes(billId)
    );
    totalCandidatesMissingBillInDb += missingBillIdsInDb.length;

    if (candidates.length > 0) {
      const result = await reconcileCreditCardBillIds(
        {
          creditCardAccountId: card.creditCardAccountId,
          userId: user.id,
          billIds: billIdsInDb,
        },
        candidates
      );

      totalBillIdUpdated += result.billIdUpdated;
      totalPlaceholderUpdated += result.billIdPlaceholderUpdated;
    }

    console.log(
      `card=${card.creditCardAccountId} source=${source} units=${requestUnits} apiTx=${cardTransactionsFetched} nullMatches=${cardNullMatchesSeen} candidatesWithBillId=${cardCandidatesWithBillId} missingBillIdsInDb=${missingBillIdsInDb.length}`
    );
  }

  console.log(
    `Backfill complete (${source}). cardsProcessed=${totalCardsProcessed}, requestUnitsFetched=${totalRequestUnitsFetched}, transactionsFetched=${totalTransactionsFetched}, nullMatches=${totalNullMatchesSeen}, candidatesWithBillId=${totalCandidatesWithBillId}`
  );
  console.log(
    `Updated billId on ${totalBillIdUpdated} transactions (placeholders updated: ${totalPlaceholderUpdated}, candidateBillIdsMissingInDb=${totalCandidatesMissingBillInDb}).`
  );
}

main().catch(error => {
  console.error("Unexpected error during backfill:", error);
  process.exit(1);
});
