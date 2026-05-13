/**
 * scripts/seed-review-user-finish-categorization.ts
 *
 * Follow-up helper for seed-review-user-demo-data.ts. After the initial seed,
 * any `UnifiedTransactions` rows for the reviewer user that are missing a
 * category (e.g. due to Gemini free-tier 429s) are re-processed sequentially
 * with the same categorization helpers the app uses. Cache hits are committed
 * without delay; LLM calls are throttled below the 5 req/min free-tier limit.
 *
 * Strictly scoped to `reviewuseteller@gmail.com` (CPF 45092868058). No other
 * user is ever read or written.
 */

import "./load-env";
import { prisma } from "@/lib/prisma";
import {
  categorizeTransaction,
  getCachedCategory,
  saveCategoryToCache,
} from "@/lib/transactions/categorization/transaction-categorization-with-cache";

const REVIEWER_EMAIL = "reviewuseteller@gmail.com";
const REVIEWER_EXPECTED_CPF = "45092868058";
// Free-tier Gemini quota is 5 RPM. ~13s between LLM calls keeps us safe.
const LLM_THROTTLE_MS = 13_000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function loadReviewerUser() {
  const user = await prisma.user.findUnique({
    where: { email: REVIEWER_EMAIL },
  });
  if (!user) {
    throw new Error(
      `Reviewer user not found by email=${REVIEWER_EMAIL}; refuse to run.`
    );
  }
  if (user.cpf !== REVIEWER_EXPECTED_CPF) {
    throw new Error(
      `Reviewer CPF mismatch: expected=${REVIEWER_EXPECTED_CPF} actual=${user.cpf}; refuse to run.`
    );
  }
  return user;
}

async function main() {
  const dbHost = (process.env.DATABASE_URL ?? "").split("@")[1] ?? "?";
  console.log(`[finish-cat] db=${dbHost} target=${REVIEWER_EMAIL}`);

  const user = await loadReviewerUser();
  console.log(`[finish-cat] user resolved id=${user.id}`);

  const rows = await prisma.unifiedTransactions.findMany({
    where: {
      userId: user.id,
      category: null,
      isBillPayment: false,
      isInvestment: false,
      sameHolder: false,
    },
    orderBy: { transactionDateTime: "asc" },
  });

  console.log(`[finish-cat] pending=${rows.length}`);
  let updated = 0;
  let failed = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const sourceTag = `${r.sourceType}/${r.creditDebitType}`;
    try {
      const cached = await getCachedCategory(
        r.transactionName,
        r.sourceType,
        r.creditDebitType,
        r.partieCnpjCpf ?? undefined
      );
      if (cached) {
        await prisma.unifiedTransactions.update({
          where: { id: r.id },
          data: { category: cached },
        });
        updated++;
        console.log(
          `[${i + 1}/${rows.length}] ${sourceTag} ${r.transactionName} -> ${cached} (cache)`
        );
        continue;
      }

      const category = await categorizeTransaction(
        {
          transactionId: r.transactionId,
          transactionName: r.transactionName,
          amount: r.amount,
          transactionDateTime: r.transactionDateTime,
          creditDebitType: r.creditDebitType,
          sourceType: r.sourceType,
          payeeMcc: r.payeeMcc ?? null,
          transactionType: r.transactionType ?? null,
          currency: r.currency,
          partieCnpjCpf: r.partieCnpjCpf ?? null,
          partiePersonType: r.partiePersonType ?? null,
        },
        false
      );

      if (category) {
        await saveCategoryToCache(
          r.transactionName,
          r.sourceType,
          r.creditDebitType,
          category,
          r.partieCnpjCpf ?? undefined
        );
        await prisma.unifiedTransactions.update({
          where: { id: r.id },
          data: { category },
        });
        updated++;
        console.log(
          `[${i + 1}/${rows.length}] ${sourceTag} ${r.transactionName} -> ${category}`
        );
      } else {
        failed++;
        console.log(
          `[${i + 1}/${rows.length}] ${sourceTag} ${r.transactionName} -> NO_CATEGORY`
        );
      }

      await sleep(LLM_THROTTLE_MS);
    } catch (error) {
      failed++;
      const msg = error instanceof Error ? error.message : String(error);
      console.log(
        `[${i + 1}/${rows.length}] ${sourceTag} ${r.transactionName} -> ERROR ${msg.slice(0, 200)}`
      );
      await sleep(LLM_THROTTLE_MS);
    }
  }

  console.log(`[finish-cat] done updated=${updated} failed=${failed}`);
}

main()
  .catch(err => {
    console.error("[finish-cat] FAILED", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
