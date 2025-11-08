import { PrismaClient } from "@prisma/client";
import { creditCardTransactionCategorization } from "./credit-card-transaction-categorization";
import { accountTransactionCategorization } from "./account-transaction-categorization";

const prisma = new PrismaClient();

/**
 * Opções de categorização
 */
export interface CategorizationOptions {
  verbose?: boolean; // Se true, exibe logs detalhados (para script manual). Default: false (para cron)
}

/**
 * Estatísticas de categorização
 */
export interface CategorizationStats {
  total: number;
  processed: number;
  skipped: number;
  cacheHits: number;
  llmCalls: number;
  duration: number;
}

/**
 * Resultado da categorização em lote
 */
export interface CategorizationResult {
  categoryMap: Map<string, string | null>;
  stats: CategorizationStats;
}

/**
 * Tipo para transação a ser categorizada (pode vir de UnifiedTransaction)
 */
export type CategorizableTransaction = {
  transactionId: string;
  transactionName: string;
  amount: number;
  transactionDateTime: Date;
  creditDebitType: string;
  sourceType: string;
  isInvestment?: boolean;
  sameHolder?: boolean;
  isBillPayment?: boolean;
  // Campos específicos de cartão de crédito
  payeeMcc?: number | null;
  // Campos específicos de conta
  transactionType?: string | null;
  currency?: string;
  partieCnpjCpf?: string | null;
};

// Estatísticas de progresso (variável interna)
let stats = {
  total: 0,
  processed: 0,
  skipped: 0,
  cacheHits: 0,
  llmCalls: 0,
  startTime: 0,
};

/**
 * Busca categoria no cache
 */
export async function getCachedCategory(
  transactionName: string,
  sourceType: string,
  creditDebitType: string
): Promise<string | null> {
  const cached = await prisma.transactionCategory.findUnique({
    where: {
      transactionName_sourceType_creditDebitType: {
        transactionName,
        sourceType,
        creditDebitType,
      },
    },
  });

  if (cached?.category) {
    stats.cacheHits++;
  }

  return cached?.category || null;
}

/**
 * Salva categoria no cache
 */
export async function saveCategoryToCache(
  transactionName: string,
  sourceType: string,
  creditDebitType: string,
  category: string
) {
  await prisma.transactionCategory.upsert({
    where: {
      transactionName_sourceType_creditDebitType: {
        transactionName,
        sourceType,
        creditDebitType,
      },
    },
    update: { category },
    create: { transactionName, sourceType, creditDebitType, category },
  });
}

/**
 * Categoriza uma transação individual com cache
 */
export async function categorizeTransaction(
  tx: CategorizableTransaction,
  verbose = false
): Promise<string | null> {
  stats.processed++;

  // Regra 1: Verificar se deve pular categorização
  if (tx.isInvestment || tx.sameHolder || tx.isBillPayment) {
    stats.skipped++;

    // ========== VERBOSE LOG: Transação pulada ==========
    if (verbose) {
      const reason = tx.isInvestment
        ? "investimento"
        : tx.sameHolder
          ? "mesma titular"
          : "pgto fatura";
      console.log(`⏭️  Pulado [${reason}]: ${tx.transactionName}`);
    }
    // ===================================================

    return null;
  }

  // Regra 2: Verificar cache primeiro
  const cachedCategory = await getCachedCategory(
    tx.transactionName,
    tx.sourceType,
    tx.creditDebitType
  );
  if (cachedCategory) {
    // ========== VERBOSE LOG: Cache hit ==========
    if (verbose) {
      console.log(
        `✅ Cache: [${tx.sourceType}/${tx.creditDebitType}] ${tx.transactionName} → ${cachedCategory}`
      );
    }
    // ============================================

    return cachedCategory;
  }

  // Regra 3: Categorizar baseado no sourceType
  stats.llmCalls++;

  // ========== VERBOSE LOG: Chamada LLM ==========
  if (verbose) {
    console.log(
      `🤖 LLM #${stats.llmCalls}: Categorizando "${tx.transactionName}"...`
    );
  }
  // ==============================================

  let result;

  if (tx.sourceType === "credit_card") {
    result = await creditCardTransactionCategorization(
      tx.transactionName,
      tx.amount,
      tx.transactionDateTime.toISOString(),
      tx.payeeMcc || null,
      tx.creditDebitType,
      tx.transactionType || undefined
    );
  } else if (tx.sourceType === "account") {
    result = await accountTransactionCategorization(
      tx.transactionName,
      tx.amount,
      tx.transactionDateTime.toISOString(),
      tx.creditDebitType,
      tx.transactionType || "",
      tx.currency,
      tx.partieCnpjCpf || ""
    );
  }

  const category = result?.categoryName || null;

  if (category) {
    await saveCategoryToCache(
      tx.transactionName,
      tx.sourceType,
      tx.creditDebitType,
      category
    );

    // ========== VERBOSE LOG: Resultado da categorização ==========
    if (verbose) {
      console.log(
        `   ✓ [${tx.sourceType}/${tx.creditDebitType}] Categorizado como: ${category}`
      );
    }
    // ==============================================================
  }

  return category;
}

/**
 * Categoriza múltiplas transações em paralelo
 *
 * @param transactions - Array de transações a serem categorizadas
 * @param options - Opções de categorização (verbose para logs detalhados)
 * @returns Objeto com mapa de categorias e estatísticas
 *
 * @example
 * // Modo verbose (script manual)
 * const result = await categorizeTransactionsBatch(transactions, { verbose: true });
 *
 * @example
 * // Modo silencioso (cron/produção)
 * const result = await categorizeTransactionsBatch(transactions, { verbose: false });
 * // ou simplesmente
 * const result = await categorizeTransactionsBatch(transactions);
 */
export async function categorizeTransactionsBatch(
  transactions: CategorizableTransaction[],
  options: CategorizationOptions = {}
): Promise<CategorizationResult> {
  const { verbose = false } = options;
  const BATCH_SIZE = 400;
  const CONCURRENT_LIMIT = 10; // Máximo de transações processadas simultaneamente (seguro para pool de 17 conexões)
  const categoryMap = new Map<string, string | null>();

  // Inicializar estatísticas
  stats = {
    total: transactions.length,
    processed: 0,
    skipped: 0,
    cacheHits: 0,
    llmCalls: 0,
    startTime: Date.now(),
  };

  // ========== VERBOSE LOG: Cabeçalho inicial ==========
  if (verbose) {
    console.log("\n" + "=".repeat(80));
    console.log(`🏷️  INICIANDO CATEGORIZAÇÃO DE ${stats.total} TRANSAÇÕES`);
    console.log("=".repeat(80) + "\n");
  } else {
    console.log(`🏷️ Categorizando ${stats.total} transações...`);
  }
  // ====================================================

  for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
    const batch = transactions.slice(i, i + BATCH_SIZE);
    const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(transactions.length / BATCH_SIZE);

    // ========== VERBOSE LOG: Cabeçalho do lote ==========
    if (verbose) {
      console.log(
        `\n📦 LOTE ${batchNumber}/${totalBatches} (${batch.length} transações)`
      );
      console.log("-".repeat(80));
    }
    // ====================================================

    // Processar batch em chunks menores para limitar concorrência e evitar esgotar pool de conexões
    const results = [];
    for (let j = 0; j < batch.length; j += CONCURRENT_LIMIT) {
      const chunk = batch.slice(j, j + CONCURRENT_LIMIT);
      const chunkResults = await Promise.all(
        chunk.map(async tx => ({
          id: tx.transactionId,
          category: await categorizeTransaction(tx, verbose),
        }))
      );
      results.push(...chunkResults);
    }

    results.forEach(r => categoryMap.set(r.id, r.category));

    // ========== VERBOSE LOG: Progresso do lote ==========
    if (verbose) {
      // Calcular progresso e tempo
      const progress = Math.round((stats.processed / stats.total) * 100);
      const elapsed = Math.round((Date.now() - stats.startTime) / 1000);
      const avgTimePerTx = elapsed / stats.processed;
      const remaining = Math.round(
        avgTimePerTx * (stats.total - stats.processed)
      );

      console.log("-".repeat(80));
      console.log(
        `📊 PROGRESSO: ${stats.processed}/${stats.total} (${progress}%)`
      );
      console.log(
        `   ⏭️  Puladas: ${stats.skipped} | ✅ Cache: ${stats.cacheHits} | 🤖 LLM: ${stats.llmCalls}`
      );
      console.log(
        `   ⏱️  Tempo: ${elapsed}s decorrido | ~${remaining}s restante`
      );
    }
    // ====================================================
  }

  // Calcular estatísticas finais
  const totalTime = Math.round((Date.now() - stats.startTime) / 1000);
  const categorizableCount = stats.total - stats.skipped;
  const cacheRate =
    categorizableCount > 0
      ? Math.round((stats.cacheHits / categorizableCount) * 100)
      : 0;

  // ========== VERBOSE LOG: Resumo final detalhado ==========
  if (verbose) {
    console.log("\n" + "=".repeat(80));
    console.log("✅ CATEGORIZAÇÃO COMPLETA!");
    console.log("=".repeat(80));
    console.log(`📊 ESTATÍSTICAS FINAIS:`);
    console.log(`   Total processadas:    ${stats.total}`);
    console.log(
      `   Puladas:              ${stats.skipped} (${Math.round((stats.skipped / stats.total) * 100)}%)`
    );
    console.log(`   Categorizadas:        ${categorizableCount}`);
    console.log(
      `   Cache hits:           ${stats.cacheHits} (${cacheRate}% de aproveitamento)`
    );
    console.log(`   Chamadas LLM novas:   ${stats.llmCalls}`);
    console.log(
      `   Tempo total:          ${totalTime}s (${Math.floor(totalTime / 60)}min ${totalTime % 60}s)`
    );
    console.log(
      `   Média por transação:  ${(totalTime / stats.total).toFixed(2)}s`
    );
    console.log("=".repeat(80) + "\n");
  } else {
    // Log compacto para produção/cron
    console.log(
      `✅ Categorização completa: ${stats.llmCalls} LLM calls, ${stats.cacheHits} cache hits (${cacheRate}%), ${totalTime}s`
    );
  }
  // =========================================================

  return {
    categoryMap,
    stats: {
      total: stats.total,
      processed: stats.processed,
      skipped: stats.skipped,
      cacheHits: stats.cacheHits,
      llmCalls: stats.llmCalls,
      duration: totalTime,
    },
  };
}
