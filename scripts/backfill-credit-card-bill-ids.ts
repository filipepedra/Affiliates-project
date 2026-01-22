#!/usr/bin/env tsx

import "./load-env";

import { prisma } from "@/lib/prisma";
import { creditCardsApi } from "@/open-finance/api";
import {
  reconcileCreditCardBillIds,
  type BillIdCandidate,
} from "@/open-finance/credit-card-bill-reconciliation";
import { requireConfirmation } from "./utils/confirm-action";

const usage = () => {
  console.error(
    "❌ Usage: npm run db:backfill-credit-card-bill-ids -- <user-id-or-email> [--card <creditCardAccountId>] [--max-bills <number|all>] [--dry-run] [--yes]"
  );
  console.error(
    "Example: npm run db:backfill-credit-card-bill-ids -- user@example.com --max-bills 30"
  );
};

const getFlagValue = (flag: string) => {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
};

async function main(): Promise<void> {
  const userArg = process.argv[2];
  const cardFilter = getFlagValue("--card");
  const dryRun = process.argv.includes("--dry-run");
  const assumeYes = process.argv.includes("--yes");
  const maxBillsArg = getFlagValue("--max-bills");

  if (!userArg) {
    usage();
    process.exit(1);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ id: userArg }, { email: userArg }],
    },
    select: { id: true, email: true, name: true },
  });

  if (!user) {
    console.error("❌ User not found");
    process.exit(1);
  }

  const maxBills =
    maxBillsArg && maxBillsArg !== "all"
      ? Number(maxBillsArg)
      : maxBillsArg === "all"
        ? null
        : 30;

  if (maxBillsArg && maxBills !== null && Number.isNaN(maxBills)) {
    console.error("❌ Invalid --max-bills value. Use a number or 'all'.");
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
    console.log("ℹ️  No credit cards found for this user.");
    process.exit(0);
  }

  const cardIds = cards.map(card => card.creditCardAccountId);
  const bills = await prisma.creditCardBill.findMany({
    where: { creditCardAccountId: { in: cardIds } },
    select: { billId: true, creditCardAccountId: true, dueDate: true },
    orderBy: { dueDate: "desc" },
    ...(maxBills ? { take: maxBills } : {}),
  });

  console.log(
    `🔎 Found ${cards.length} card(s) and ${bills.length} bill(s) to backfill for ${
      user.email ?? user.id
    }`
  );

  if (maxBills === 30) {
    console.log(
      "ℹ️  Defaulting to 30 bills per run to align with Open Finance historical limits."
    );
  }

  if (dryRun) {
    console.log("🧪 Dry-run enabled; no API calls or updates will be made.");
    process.exit(0);
  }

  await requireConfirmation(
    `Confirm bill ID backfill for ${user.email ?? user.id}?`,
    { assumeYes }
  );

  const billsByCard = new Map<string, string[]>();
  for (const bill of bills) {
    const current = billsByCard.get(bill.creditCardAccountId) ?? [];
    current.push(bill.billId);
    billsByCard.set(bill.creditCardAccountId, current);
  }

  let totalBillsFetched = 0;
  let totalTransactionsFetched = 0;
  let totalBillIdUpdated = 0;
  let totalPlaceholderUpdated = 0;

  for (const card of cards) {
    const billIds = billsByCard.get(card.creditCardAccountId) ?? [];
    if (billIds.length === 0) {
      continue;
    }

    const candidates: BillIdCandidate[] = [];

    for (const billId of billIds) {
      try {
        const transactions = await creditCardsApi.getBillTransactions(
          card.consentId,
          card.creditCardAccountId,
          billId
        );
        totalBillsFetched += 1;
        totalTransactionsFetched += transactions.length;

        for (const transaction of transactions) {
          if (!transaction.billId) {
            continue;
          }
          candidates.push({
            transactionId: transaction.transactionId,
            billId: transaction.billId,
          });
        }
      } catch (error) {
        console.warn(
          `⚠️  Failed to fetch bill ${billId} for card ${card.creditCardAccountId}:`,
          error
        );
      }
    }

    if (candidates.length === 0) {
      continue;
    }

    const result = await reconcileCreditCardBillIds(
      {
        creditCardAccountId: card.creditCardAccountId,
        userId: user.id,
        billIds,
      },
      candidates
    );

    totalBillIdUpdated += result.billIdUpdated;
    totalPlaceholderUpdated += result.billIdPlaceholderUpdated;
  }

  console.log(
    `✅ Backfill complete. Bills fetched: ${totalBillsFetched}, transactions fetched: ${totalTransactionsFetched}`
  );
  console.log(
    `✅ Updated billId on ${totalBillIdUpdated} transactions (placeholders updated: ${totalPlaceholderUpdated}).`
  );
}

main().catch(error => {
  console.error("❌ Unexpected error during backfill:", error);
  process.exit(1);
});
