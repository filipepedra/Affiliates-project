import { prisma } from "@/lib/prisma";
import { creditCardTransactionCategorization } from "./credit-card-transaction-categorization";
import { accountTransactionCategorization } from "./account-transaction-categorization";
import {
  buildCategoryKey,
  getPartieCnpjCpfKeyValue,
  normalizePartieCnpjCpf,
} from "./cache-key";
import PostHogClient from "@/lib/posthog";
import {
  CATEGORIZATION_EVENTS,
  CATEGORIZATION_EVENT_PROPERTIES,
} from "@/lib/analytics/categorization-events";
import { LLMCategorizationError } from "@/lib/errors/llm-categorization-error";

const isProduction = process.env.NODE_ENV === "production";
const posthog = isProduction ? PostHogClient() : null;
const NON_RETRYABLE_LLM_REASONS = new Set([
  "unsupported_credit_debit_type",
  "missing_summary",
  "missing_classification",
]);
const NON_RETRYABLE_MESSAGE_PATTERNS = [
  /status 400\b/i,
  /status 401\b/i,
  /status 403\b/i,
  /invalid api key/i,
  /api key/i,
];
const RETRYABLE_MESSAGE_PATTERNS = [
  /status 429\b/i,
  /rate limit/i,
  /status 5\d\d\b/i,
];
const QUOTA_EXCEEDED_MESSAGE_PATTERNS = [
  /\bquota\b/i,
  /\bresource[_\s-]?exhausted\b/i,
  /exceeded your current quota/i,
];
const QUOTA_EXCEEDED_REASON_PATTERNS = [
  /\bquota\b/,
  /\bresource[_\s-]?exhausted\b/,
];

export type RetryableLLMFailureReason =
  | "llm_retryable_error"
  | "quota_exceeded"
  | "rate_limited"
  | "provider_unavailable"
  | "timeout";

export type RetryableLLMFailureDetail = {
  reason: RetryableLLMFailureReason;
  llmReason?: string;
  errorName?: string;
  errorMessage?: string;
};

const MAX_LLM_ERROR_MESSAGE_LENGTH = 240;

const sanitizeErrorMessage = (message?: string): string | undefined => {
  if (!message) {
    return undefined;
  }
  const normalized = message.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return undefined;
  }
  if (normalized.length <= MAX_LLM_ERROR_MESSAGE_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_LLM_ERROR_MESSAGE_LENGTH)}...`;
};

const getRetryableLLMFailureDetail = (
  error: LLMCategorizationError,
  fallbackReason: RetryableLLMFailureReason
): RetryableLLMFailureDetail => {
  const details = error.details ?? {};
  const rawLlmReason = details["llmReason"];
  const rawErrorName = details["errorName"];
  const rawErrorMessage = details["errorMessage"];
  const failureDetail: RetryableLLMFailureDetail = {
    reason: normalizeRetryableLLMFailureReason(error.reason) ?? fallbackReason,
  };

  if (typeof rawLlmReason === "string" && rawLlmReason.length > 0) {
    failureDetail.llmReason = rawLlmReason;
  }

  const errorName =
    typeof rawErrorName === "string" && rawErrorName.length > 0
      ? rawErrorName
      : error.originalError?.name;
  if (errorName) {
    failureDetail.errorName = errorName;
  }

  const messageToSanitize =
    typeof rawErrorMessage === "string" && rawErrorMessage.length > 0
      ? rawErrorMessage
      : error.originalError?.message;
  const sanitizedMessage = sanitizeErrorMessage(messageToSanitize);
  if (sanitizedMessage) {
    failureDetail.errorMessage = sanitizedMessage;
  }

  return failureDetail;
};

const normalizeRetryableLLMFailureReason = (
  reason?: string
): RetryableLLMFailureReason => {
  const normalizedReason = (reason ?? "").toLowerCase();
  if (normalizedReason === "quota_exceeded") {
    return "quota_exceeded";
  }
  if (normalizedReason === "rate_limited") {
    return "rate_limited";
  }
  if (normalizedReason === "provider_unavailable") {
    return "provider_unavailable";
  }
  if (normalizedReason === "timeout") {
    return "timeout";
  }
  return "llm_retryable_error";
};

const classifyRetryableLLMFailure = (
  reason: string,
  error?: Error
): RetryableLLMFailureReason => {
  const normalizedReason = reason.toLowerCase();
  const message = error?.message ?? "";
  if (
    QUOTA_EXCEEDED_REASON_PATTERNS.some(pattern =>
      pattern.test(normalizedReason)
    ) ||
    QUOTA_EXCEEDED_MESSAGE_PATTERNS.some(pattern => pattern.test(message))
  ) {
    return "quota_exceeded";
  }
  if (
    normalizedReason.includes("rate_limit") ||
    /status 429\b/i.test(message) ||
    /rate limit/i.test(message)
  ) {
    return "rate_limited";
  }
  if (
    normalizedReason.includes("timeout") ||
    error?.name === "LLMTimeoutError" ||
    /timeout/i.test(message)
  ) {
    return "timeout";
  }
  if (
    normalizedReason.includes("provider_unavailable") ||
    /status 5\d\d\b/i.test(message)
  ) {
    return "provider_unavailable";
  }
  return "llm_retryable_error";
};

const isRetryableLLMError = (reason: string, error?: Error): boolean => {
  if (NON_RETRYABLE_LLM_REASONS.has(reason)) {
    return false;
  }

  if (!error) {
    return true;
  }

  if (error.name === "LLMTimeoutError") {
    return true;
  }

  const message = error.message ?? "";
  if (NON_RETRYABLE_MESSAGE_PATTERNS.some(pattern => pattern.test(message))) {
    return false;
  }

  if (RETRYABLE_MESSAGE_PATTERNS.some(pattern => pattern.test(message))) {
    return true;
  }

  return true;
};

/**
 * Opções de categorização
 */
export interface CategorizationOptions {
  verbose?: boolean; // Se true, exibe logs detalhados (para script manual). Default: false (para cron)
  timeBudgetMs?: number; // Limite de tempo para processar o lote (em ms)
  batchSize?: number; // Tamanho do batch para lookup em cache
  concurrentLimit?: number; // Máximo de transações processadas simultaneamente
  throwOnLLMError?: boolean; // Se true, captura erros retryable da LLM para reenqueue (uso no Inngest)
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
  meta?: {
    timeBudgetExceeded: boolean;
    processedTransactionIds: string[];
    failedTransactionIds?: string[];
    failedTransactionReasons?: Record<string, RetryableLLMFailureReason>;
    failedTransactionDetails?: Record<string, RetryableLLMFailureDetail>;
    failedReasonCounts?: Partial<Record<RetryableLLMFailureReason, number>>;
  };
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

type CategorizationStatsState = {
  total: number;
  processed: number;
  skipped: number;
  cacheHits: number;
  llmCalls: number;
  startTime: number;
};

/**
 * Busca categoria no cache
 */
export async function getCachedCategory(
  transactionName: string,
  sourceType: string,
  creditDebitType: string,
  partieCnpjCpf?: string | null
): Promise<string | null> {
  const partieCnpjCpfKey = getPartieCnpjCpfKeyValue(partieCnpjCpf);

  const cached = await prisma.transactionCategory.findUnique({
    where: {
      transactionName_sourceType_creditDebitType_partieCnpjCpf: {
        transactionName,
        sourceType,
        creditDebitType,
        partieCnpjCpf: partieCnpjCpfKey,
      },
    },
  });

  return cached?.category || null;
}

/**
 * Salva categoria no cache
 */
export async function saveCategoryToCache(
  transactionName: string,
  sourceType: string,
  creditDebitType: string,
  category: string,
  partieCnpjCpf?: string | null
) {
  const partieCnpjCpfKey = getPartieCnpjCpfKeyValue(partieCnpjCpf);

  await prisma.transactionCategory.upsert({
    where: {
      transactionName_sourceType_creditDebitType_partieCnpjCpf: {
        transactionName,
        sourceType,
        creditDebitType,
        partieCnpjCpf: partieCnpjCpfKey,
      },
    },
    update: { category },
    create: {
      transactionName,
      sourceType,
      creditDebitType,
      category,
      partieCnpjCpf: partieCnpjCpfKey,
    },
  });
}

/**
 * Categoriza uma transação individual com cache
 */
export async function categorizeTransaction(
  tx: CategorizableTransaction,
  verbose = false,
  cacheMap?: Map<string, string>,
  stats?: CategorizationStatsState,
  throwOnLLMError = false
): Promise<string | null> {
  if (stats) {
    stats.processed++;
  }

  // Regra 1: Verificar se deve pular categorização
  if (tx.isInvestment || tx.sameHolder || tx.isBillPayment) {
    if (stats) {
      stats.skipped++;
    }

    // ========== VERBOSE LOG: Transação pulada ==========
    if (verbose) {
      const reason = tx.isInvestment
        ? "investment"
        : tx.sameHolder
          ? "same holder"
          : "bill payment";
      console.log(`⏭️  Skipped [${reason}]: ${tx.transactionName}`);
    }
    // ===================================================

    return null;
  }

  // Regra 2: Verificar cache primeiro
  const cacheKey = buildCategoryKey(
    tx.transactionName,
    tx.sourceType,
    tx.creditDebitType,
    tx.partieCnpjCpf
  );
  let cachedCategory: string | null = null;

  if (cacheMap) {
    // Usar cacheMap fornecido (batch lookup)
    cachedCategory = cacheMap.get(cacheKey) || null;
    if (cachedCategory && stats) {
      stats.cacheHits++;
    }
  } else {
    // Fallback para query individual (compatibilidade retroativa)
    cachedCategory = await getCachedCategory(
      tx.transactionName,
      tx.sourceType,
      tx.creditDebitType,
      tx.partieCnpjCpf
    );
    if (cachedCategory && stats) {
      stats.cacheHits++;
    }
  }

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
  if (stats) {
    stats.llmCalls++;
  }

  // ========== VERBOSE LOG: Chamada LLM ==========
  if (verbose) {
    const llmCallCount = stats ? stats.llmCalls : 0;
    console.log(
      `🤖 LLM #${llmCallCount}: Categorizing "${tx.transactionName}"...`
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

  if (result?.status === "error" && posthog) {
    posthog.capture({
      distinctId: "server",
      event: CATEGORIZATION_EVENTS.failed,
      properties: {
        [CATEGORIZATION_EVENT_PROPERTIES.sourceType]: tx.sourceType,
        [CATEGORIZATION_EVENT_PROPERTIES.creditDebitType]: tx.creditDebitType,
        [CATEGORIZATION_EVENT_PROPERTIES.reason]: result.reason,
      },
    });
  }

  if (result?.status === "error" && throwOnLLMError) {
    const retryable = isRetryableLLMError(result.reason, result.error);
    if (retryable) {
      const retryableReason = classifyRetryableLLMFailure(
        result.reason,
        result.error
      );
      console.error(
        `LLM categorization failed for transaction ${tx.transactionId} (${result.reason}); marking for retry (${retryableReason}).`
      );
      throw new LLMCategorizationError(
        `LLM categorization failed (${result.reason})`,
        {
          originalError: result.error,
          reason: retryableReason,
          retryable,
          details: {
            llmReason: result.reason,
            errorName: result.error?.name,
            errorMessage: sanitizeErrorMessage(result.error?.message),
          },
        }
      );
    }
    console.warn(
      `LLM categorization failed for transaction ${tx.transactionId} (${result.reason}); not retrying.`
    );
  }

  const category =
    result && result.status === "ok" ? result.result.categoryName : null;

  // Não salvar no cache aqui - será feito em batch no final
  // Apenas retornar a categoria

  // ========== VERBOSE LOG: Resultado da categorização ==========
  if (verbose && category) {
    console.log(
      `   ✓ [${tx.sourceType}/${tx.creditDebitType}] Categorized as: ${category}`
    );
  }
  // ==============================================================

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
  const { verbose = false, timeBudgetMs, throwOnLLMError = false } = options;
  const envBatchSize = Number.parseInt(
    process.env.CATEGORIZATION_BATCH_SIZE ?? "",
    10
  );
  const envConcurrentLimit = Number.parseInt(
    process.env.CATEGORIZATION_CONCURRENT_LIMIT ?? "",
    10
  );
  const BATCH_SIZE =
    options.batchSize ?? (Number.isFinite(envBatchSize) ? envBatchSize : 400);
  const CONCURRENT_LIMIT =
    options.concurrentLimit ??
    (Number.isFinite(envConcurrentLimit) ? envConcurrentLimit : 1);
  const resolvedBatchSize = Math.max(1, BATCH_SIZE);
  const resolvedConcurrentLimit = Math.max(1, CONCURRENT_LIMIT);
  const categoryMap = new Map<string, string | null>();
  const processedTransactionIds: string[] = [];
  const failedTransactionIds: string[] = [];
  const failedTransactionReasons: Record<string, RetryableLLMFailureReason> =
    {};
  const failedTransactionDetails: Record<string, RetryableLLMFailureDetail> =
    {};
  const failedReasonCounts = new Map<RetryableLLMFailureReason, number>();
  const deadlineMs = timeBudgetMs ? Date.now() + timeBudgetMs : null;

  // Inicializar estatísticas (por execução)
  const stats: CategorizationStatsState = {
    total: transactions.length,
    processed: 0,
    skipped: 0,
    cacheHits: 0,
    llmCalls: 0,
    startTime: Date.now(),
  };

  // ========== BATCH CACHE LOOKUP: Buscar todas as categorias do cache de uma vez ==========
  const cacheKeys = transactions
    .filter(tx => !tx.isInvestment && !tx.sameHolder && !tx.isBillPayment)
    .map(tx => ({
      transactionName: tx.transactionName,
      sourceType: tx.sourceType,
      creditDebitType: tx.creditDebitType,
      partieCnpjCpf: getPartieCnpjCpfKeyValue(tx.partieCnpjCpf),
    }));

  // Buscar todas as categorias do cache em uma única query
  // Evitar OR vazio que causaria erro no Prisma
  const cachedCategories =
    cacheKeys.length > 0
      ? await prisma.transactionCategory.findMany({
          where: {
            OR: cacheKeys.map(key => ({
              transactionName: key.transactionName,
              sourceType: key.sourceType,
              creditDebitType: key.creditDebitType,
              partieCnpjCpf: key.partieCnpjCpf,
            })),
          },
        })
      : [];

  // Criar Map para lookup O(1): key format = "transactionName|sourceType|creditDebitType"
  const cacheMap = new Map<string, string>(
    cachedCategories.map(c => [
      buildCategoryKey(
        c.transactionName,
        c.sourceType,
        c.creditDebitType,
        normalizePartieCnpjCpf(c.partieCnpjCpf)
      ),
      c.category,
    ])
  );

  if (verbose && cacheMap.size > 0) {
    console.log(`📦 Cache batch lookup: ${cacheMap.size} categories found`);
  }

  // Array para acumular novas categorias que serão salvas em batch no final
  const newCacheEntries: Array<{
    transactionName: string;
    sourceType: string;
    creditDebitType: string;
    category: string;
    partieCnpjCpf: string;
  }> = [];
  // ========================================================================================

  // ========== VERBOSE LOG: Cabeçalho inicial ==========
  if (verbose) {
    console.log("\n" + "=".repeat(80));
    console.log(`🏷️  STARTING CATEGORIZATION OF ${stats.total} TRANSACTIONS`);
    console.log("=".repeat(80) + "\n");
  } else {
    console.log(`🏷️ Categorizing ${stats.total} transactions...`);
  }
  // ====================================================

  let timeBudgetExceeded = false;
  for (let i = 0; i < transactions.length; i += resolvedBatchSize) {
    if (deadlineMs && Date.now() > deadlineMs) {
      timeBudgetExceeded = true;
      break;
    }
    const batch = transactions.slice(i, i + resolvedBatchSize);
    const batchNumber = Math.floor(i / resolvedBatchSize) + 1;
    const totalBatches = Math.ceil(transactions.length / resolvedBatchSize);

    // ========== VERBOSE LOG: Cabeçalho do lote ==========
    if (verbose) {
      console.log(
        `\n📦 BATCH ${batchNumber}/${totalBatches} (${batch.length} transactions)`
      );
      console.log("-".repeat(80));
    }
    // ====================================================

    // Processar batch em chunks menores para limitar concorrência e evitar esgotar pool de conexões
    for (let j = 0; j < batch.length; j += resolvedConcurrentLimit) {
      if (deadlineMs && Date.now() > deadlineMs) {
        timeBudgetExceeded = true;
        break;
      }
      const chunk = batch.slice(j, j + resolvedConcurrentLimit);
      const chunkResults = await Promise.all(
        chunk.map(async tx => {
          try {
            const category = await categorizeTransaction(
              tx,
              verbose,
              cacheMap,
              stats,
              throwOnLLMError
            );
            processedTransactionIds.push(tx.transactionId);
            const partieCnpjCpfKey = getPartieCnpjCpfKeyValue(tx.partieCnpjCpf);

            // Se categoria foi encontrada e não está no cache, adicionar para salvar em batch
            if (category) {
              const cacheKey = buildCategoryKey(
                tx.transactionName,
                tx.sourceType,
                tx.creditDebitType,
                tx.partieCnpjCpf
              );
              if (!cacheMap.has(cacheKey)) {
                newCacheEntries.push({
                  transactionName: tx.transactionName,
                  sourceType: tx.sourceType,
                  creditDebitType: tx.creditDebitType,
                  category: category,
                  partieCnpjCpf: partieCnpjCpfKey,
                });
                // Adicionar ao cacheMap para evitar duplicatas
                cacheMap.set(cacheKey, category);
              }
            }

            return {
              id: tx.transactionId,
              category: category,
            };
          } catch (error) {
            const captured =
              error instanceof Error ? error : new Error(String(error));
            if (
              throwOnLLMError &&
              (captured instanceof LLMCategorizationError ||
                captured.name === "LLMCategorizationError")
            ) {
              const retryable =
                captured instanceof LLMCategorizationError
                  ? captured.retryable
                  : true;
              if (retryable) {
                failedTransactionIds.push(tx.transactionId);
                const failureReason =
                  captured instanceof LLMCategorizationError
                    ? normalizeRetryableLLMFailureReason(captured.reason)
                    : "llm_retryable_error";
                failedTransactionReasons[tx.transactionId] = failureReason;
                failedTransactionDetails[tx.transactionId] =
                  captured instanceof LLMCategorizationError
                    ? getRetryableLLMFailureDetail(captured, failureReason)
                    : (() => {
                        const detail: RetryableLLMFailureDetail = {
                          reason: failureReason,
                        };
                        if (captured.name) {
                          detail.errorName = captured.name;
                        }
                        const sanitizedMessage = sanitizeErrorMessage(
                          captured.message
                        );
                        if (sanitizedMessage) {
                          detail.errorMessage = sanitizedMessage;
                        }
                        return detail;
                      })();
                failedReasonCounts.set(
                  failureReason,
                  (failedReasonCounts.get(failureReason) ?? 0) + 1
                );
                return {
                  id: tx.transactionId,
                  category: null,
                };
              }
            }
            throw captured;
          }
        })
      );
      chunkResults.forEach(r => categoryMap.set(r.id, r.category));
      if (deadlineMs && Date.now() > deadlineMs) {
        timeBudgetExceeded = true;
        break;
      }
    }

    if (timeBudgetExceeded) {
      break;
    }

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
        `📊 PROGRESS: ${stats.processed}/${stats.total} (${progress}%)`
      );
      console.log(
        `   ⏭️  Skipped: ${stats.skipped} | ✅ Cache: ${stats.cacheHits} | 🤖 LLM: ${stats.llmCalls}`
      );
      console.log(
        `   ⏱️  Time: ${elapsed}s elapsed | ~${remaining}s remaining`
      );
    }
    // ====================================================
  }

  if (timeBudgetExceeded) {
    console.log(
      "⏱️  Time budget atingido; retornando restante para reenqueue."
    );
  }

  // ========== BATCH SAVE TO CACHE: Salvar todas as novas categorias de uma vez ==========
  if (newCacheEntries.length > 0) {
    await prisma.transactionCategory.createMany({
      data: newCacheEntries,
      skipDuplicates: true,
    });
    if (verbose) {
      console.log(`💾 ${newCacheEntries.length} new categories saved to cache`);
    }
  }
  // =======================================================================================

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
    console.log("✅ CATEGORIZATION COMPLETE!");
    console.log("=".repeat(80));
    console.log("📊 FINAL STATS:");
    console.log(`   Total processed:      ${stats.total}`);
    console.log(
      `   Skipped:              ${stats.skipped} (${Math.round((stats.skipped / stats.total) * 100)}%)`
    );
    console.log(`   Categorized:          ${categorizableCount}`);
    console.log(
      `   Cache hits:           ${stats.cacheHits} (${cacheRate}% hit rate)`
    );
    console.log(`   New LLM calls:         ${stats.llmCalls}`);
    console.log(
      `   Total time:           ${totalTime}s (${Math.floor(totalTime / 60)}min ${totalTime % 60}s)`
    );
    console.log(
      `   Avg per transaction:  ${(totalTime / stats.total).toFixed(2)}s`
    );
    console.log("=".repeat(80) + "\n");
  } else {
    // Log compacto para produção/cron
    console.log(
      `✅ Categorization complete: ${stats.llmCalls} LLM calls, ${stats.cacheHits} cache hits (${cacheRate}%), ${totalTime}s`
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
    meta: {
      timeBudgetExceeded,
      processedTransactionIds,
      failedTransactionIds: failedTransactionIds.length
        ? Array.from(new Set(failedTransactionIds))
        : [],
      failedTransactionReasons,
      failedTransactionDetails,
      failedReasonCounts: Object.fromEntries(failedReasonCounts.entries()),
    },
  };
}
