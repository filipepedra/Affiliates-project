import { PrismaClient } from "@prisma/client";
import { creditCardTransactionCategorization } from "./credit-card-transaction-categorization";
import { accountTransactionCategorization } from "./account-transaction-categorization";

const prisma = new PrismaClient();

/**
 * Busca categoria no cache
 */
export async function getCachedCategory(
  transactionName: string
): Promise<string | null> {
  const cached = await prisma.transactionCategory.findUnique({
    where: { transactionName },
  });
  return cached?.category || null;
}

/**
 * Salva categoria no cache
 */
export async function saveCategoryToCache(
  transactionName: string,
  category: string
) {
  await prisma.transactionCategory.upsert({
    where: { transactionName },
    update: { category },
    create: { transactionName, category },
  });
}

/**
 * Categoriza uma transação individual com cache
 */
export async function categorizeTransaction(tx: any): Promise<string | null> {
  // Regra 1: Verificar se deve pular categorização
  if (tx.isInvestment || tx.sameHolder || tx.isBillPayment) {
    return null;
  }

  // Regra 2: Verificar cache primeiro
  const cachedCategory = await getCachedCategory(tx.transactionName);
  if (cachedCategory) {
    console.log(`✅ Cache: ${tx.transactionName} → ${cachedCategory}`);
    return cachedCategory;
  }

  // Regra 3: Categorizar baseado no sourceType
  let result;

  if (tx.sourceType === "credit_card") {
    result = await creditCardTransactionCategorization(
      tx.transactionName,
      tx.amount,
      tx.transactionDateTime.toISOString(),
      tx.payeeMcc || null,
      tx.creditDebitType
    );
  } else if (tx.sourceType === "account") {
    result = await accountTransactionCategorization(
      tx.transactionName,
      tx.amount,
      tx.transactionDateTime.toISOString(),
      tx.creditDebitType,
      tx.transactionType || "",
      tx.currency,
      "" // partieCnpjCpf - pode ser melhorado depois
    );
  }

  const category = result?.categoryName || null;

  // Regra 4: Salvar no cache se categorizou
  if (category) {
    await saveCategoryToCache(tx.transactionName, category);
  }

  return category;
}

/**
 * Categoriza múltiplas transações em paralelo
 */
export async function categorizeTransactionsBatch(
  transactions: any[]
): Promise<Map<string, string | null>> {
  const BATCH_SIZE = 10; // 10 transações em paralelo
  const categoryMap = new Map<string, string | null>();

  for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
    const batch = transactions.slice(i, i + BATCH_SIZE);

    const results = await Promise.all(
      batch.map(async tx => ({
        id: tx.transactionId,
        category: await categorizeTransaction(tx),
      }))
    );

    results.forEach(r => categoryMap.set(r.id, r.category));

    console.log(
      `📦 Categorizado lote ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(transactions.length / BATCH_SIZE)}`
    );
  }

  return categoryMap;
}
