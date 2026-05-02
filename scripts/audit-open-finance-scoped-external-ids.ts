#!/usr/bin/env tsx

import "./load-env";

import { prisma } from "@/lib/prisma";
import { requireConfirmation } from "./utils/confirm-action";

type CollisionKind = "bill" | "paymentMethod" | "limit";

type AffectedCard = {
  creditCardAccountId: string;
  userId: string;
  kind: CollisionKind;
  externalId: string;
};

const usage = () => {
  console.error(
    "Usage: npm run open-finance:audit-scoped-external-ids -- [--user <user-id-or-email>] [--card <creditCardAccountId>] [--apply] [--yes]"
  );
};

const getFlagValue = (flag: string) => {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
};

const groupAffectedCards = (cards: AffectedCard[]) => {
  const grouped = new Map<string, AffectedCard[]>();
  for (const card of cards) {
    const existing = grouped.get(card.creditCardAccountId) ?? [];
    existing.push(card);
    grouped.set(card.creditCardAccountId, existing);
  }
  return grouped;
};

async function resolveUserId(userArg: string | null) {
  if (!userArg) return null;

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ id: userArg }, { email: userArg }],
    },
    select: { id: true },
  });

  if (!user) {
    console.error("User not found.");
    process.exit(1);
  }

  return user.id;
}

async function main() {
  if (process.argv.includes("--help")) {
    usage();
    process.exit(0);
  }

  const userId = await resolveUserId(getFlagValue("--user"));
  const cardFilter = getFlagValue("--card");
  const apply = process.argv.includes("--apply");
  const assumeYes = process.argv.includes("--yes");

  const cardWhere = {
    ...(userId ? { userId } : {}),
    ...(cardFilter ? { creditCardAccountId: cardFilter } : {}),
  };

  const [billCollisions, paymentMethodCollisions, limitCollisions] =
    await Promise.all([
      prisma.creditCardBill.groupBy({
        by: ["billId"],
        _count: { creditCardAccountId: true },
        having: {
          billId: {
            _count: { gt: 1 },
          },
        },
      }),
      prisma.paymentMethod.groupBy({
        by: ["identificationNumber"],
        _count: { creditCardId: true },
        having: {
          identificationNumber: {
            _count: { gt: 1 },
          },
        },
      }),
      prisma.creditCardLimits.groupBy({
        by: ["identificationNumber"],
        _count: { creditCardAccountId: true },
        having: {
          identificationNumber: {
            _count: { gt: 1 },
          },
        },
      }),
    ]);

  const [billRows, paymentMethodRows, limitRows] = await Promise.all([
    prisma.creditCardBill.findMany({
      where: {
        creditCard: cardWhere,
        billId: { in: billCollisions.map(collision => collision.billId) },
      },
      select: {
        billId: true,
        creditCardAccountId: true,
        creditCard: { select: { userId: true } },
      },
    }),
    prisma.paymentMethod.findMany({
      where: {
        creditCard: cardWhere,
        identificationNumber: {
          in: paymentMethodCollisions.map(
            collision => collision.identificationNumber
          ),
        },
      },
      select: {
        identificationNumber: true,
        creditCardId: true,
        creditCard: { select: { userId: true } },
      },
    }),
    prisma.creditCardLimits.findMany({
      where: {
        creditCard: cardWhere,
        identificationNumber: {
          in: limitCollisions.map(collision => collision.identificationNumber),
        },
      },
      select: {
        identificationNumber: true,
        creditCardAccountId: true,
        creditCard: { select: { userId: true } },
      },
    }),
  ]);

  const affectedCards: AffectedCard[] = [
    ...billRows.map(row => ({
      creditCardAccountId: row.creditCardAccountId,
      userId: row.creditCard.userId,
      kind: "bill" as const,
      externalId: row.billId,
    })),
    ...paymentMethodRows.map(row => ({
      creditCardAccountId: row.creditCardId,
      userId: row.creditCard.userId,
      kind: "paymentMethod" as const,
      externalId: row.identificationNumber,
    })),
    ...limitRows.map(row => ({
      creditCardAccountId: row.creditCardAccountId,
      userId: row.creditCard.userId,
      kind: "limit" as const,
      externalId: row.identificationNumber,
    })),
  ];

  const grouped = groupAffectedCards(affectedCards);
  console.log("Scoped Open Finance external ID audit summary", {
    duplicateBillIds: billCollisions.length,
    duplicatePaymentMethodIds: paymentMethodCollisions.length,
    duplicateLimitIds: limitCollisions.length,
    affectedCards: grouped.size,
    collisionDetectionScope: "global",
    affectedCardsScope:
      userId || cardFilter
        ? { userId: userId ?? undefined, cardFilter }
        : "all",
    mode: apply ? "apply" : "dry-run",
  });

  for (const [creditCardAccountId, entries] of grouped.entries()) {
    const kinds = Array.from(new Set(entries.map(entry => entry.kind))).join(
      ","
    );
    const userIds = Array.from(
      new Set(entries.map(entry => entry.userId))
    ).join(",");
    console.log(
      `card=${creditCardAccountId} userIds=${userIds} collisionKinds=${kinds} collisionCount=${entries.length}`
    );
  }

  if (!apply) {
    console.log("Dry-run enabled; no rows were updated.");
    return;
  }

  const creditCardAccountIds = Array.from(grouped.keys());
  if (creditCardAccountIds.length === 0) {
    console.log("No affected cards to update.");
    return;
  }

  await requireConfirmation(
    `Reset sync cursors for ${creditCardAccountIds.length} affected credit card(s)?`,
    { assumeYes }
  );

  const result = await prisma.creditCard.updateMany({
    where: { creditCardAccountId: { in: creditCardAccountIds } },
    data: {
      detailsSyncedAt: null,
      lastTransactionUpdate: null,
      lastTransactionSync: null,
    },
  });

  console.log("Scoped Open Finance external ID repair complete", {
    affectedCards: creditCardAccountIds.length,
    updatedCards: result.count,
  });
}

main().catch(error => {
  console.error("Unexpected error during scoped external ID audit:", error);
  process.exit(1);
});
