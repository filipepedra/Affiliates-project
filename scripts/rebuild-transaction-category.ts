#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  buildCategoryKey,
  getPartieCnpjCpfKeyValue,
} from "../src/lib/transactions/categorization/cache-key";
import { normalizeCategoryForStorage } from "../src/lib/categories/category-display";

config();

const prisma = new PrismaClient();
const BATCH_SIZE = 500;

type NewEntry = {
  transactionName: string;
  sourceType: string;
  creditDebitType: string;
  category: string;
  partieCnpjCpf: string;
};

function logSummary(
  processed: number,
  inserted: number,
  normalizedCategories: number,
  skippedMissingCategory: number,
  durationMs: number
) {
  console.log("\n✅ Rebuild completed");
  console.log(`   Processed:   ${processed}`);
  console.log(`   Inserted:    ${inserted}`);
  console.log(`   Normalized categories: ${normalizedCategories}`);
  console.log(`   No category (skipped): ${skippedMissingCategory}`);
  console.log(`   Time:        ${(durationMs / 1000).toFixed(1)}s`);
}

async function rebuildTransactionCategory() {
  const start = Date.now();
  let processed = 0;
  let inserted = 0;
  let normalizedCategories = 0;
  let skippedMissingCategory = 0;
  let cursor: { id: string } | null = null;

  while (true) {
    const transactions: Array<{
      id: string;
      transactionName: string;
      sourceType: string;
      creditDebitType: string;
      category: string | null;
      partieCnpjCpf: string | null;
    }> = await prisma.unifiedTransactions.findMany({
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor } : {}),
      orderBy: [{ transactionDateTime: "desc" }, { id: "desc" }],
      select: {
        id: true,
        transactionName: true,
        sourceType: true,
        creditDebitType: true,
        category: true,
        partieCnpjCpf: true,
      },
    });

    if (transactions.length === 0) break;

    processed += transactions.length;

    const newEntries: NewEntry[] = [];
    const seenKeys = new Set<string>();

    for (const tx of transactions) {
      if (!tx.category) {
        skippedMissingCategory++;
        continue;
      }

      const partieCnpjCpfKey = getPartieCnpjCpfKeyValue(tx.partieCnpjCpf);
      const cacheKey = buildCategoryKey(
        tx.transactionName,
        tx.sourceType,
        tx.creditDebitType,
        tx.partieCnpjCpf
      );

      if (seenKeys.has(cacheKey)) continue;
      seenKeys.add(cacheKey);
      const normalizedCategory = normalizeCategoryForStorage(tx.category);
      if (normalizedCategory !== tx.category) {
        normalizedCategories++;
      }

      newEntries.push({
        transactionName: tx.transactionName,
        sourceType: tx.sourceType,
        creditDebitType: tx.creditDebitType,
        category: normalizedCategory,
        partieCnpjCpf: partieCnpjCpfKey,
      });
    }

    if (newEntries.length > 0) {
      const result = await prisma.transactionCategory.createMany({
        data: newEntries,
        skipDuplicates: true,
      });
      inserted += result.count;
    }

    cursor = { id: transactions[transactions.length - 1].id };
  }

  logSummary(
    processed,
    inserted,
    normalizedCategories,
    skippedMissingCategory,
    Date.now() - start
  );
}

rebuildTransactionCategory()
  .catch(error => {
    console.error("❌ Error rebuilding TransactionCategory", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
