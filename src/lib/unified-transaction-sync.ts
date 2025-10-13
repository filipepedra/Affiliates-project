import { PrismaClient } from "@prisma/client";
import {
  processBillPayments,
  type UnifiedTransaction as BillPaymentTransaction,
} from "@/lib/bill-payment-identifier";
import { processInvestments } from "@/lib/investment-identifier";
import { categorizeTransactionsBatch } from "@/lib/transactions/categorization/transaction-categorization-with-cache";
import {
  transformAccountTransaction,
  transformCreditCardTransaction,
} from "@/lib/transactions/unified-transactions/unified-transactions";

const prisma = new PrismaClient();

/**
 * Sincroniza e categoriza unified transactions para um usuário específico
 *
 * Esta função:
 * 1. Busca transações de conta e cartão de crédito do usuário
 * 2. Transforma para o formato UnifiedTransactions
 * 3. Identifica pagamentos de fatura e investimentos
 * 4. Categoriza usando IA com cache
 * 5. Salva/atualiza na tabela UnifiedTransactions
 *
 * @param userId - ID do usuário no banco de dados
 * @param options - Opções de configuração
 * @returns Promise que resolve quando a sincronização termina
 *
 * @example
 * // Modo silencioso (padrão para uso em produção/cron)
 * await syncAndCategorizeUnifiedTransactionsForUser(userId);
 *
 * @example
 * // Modo verbose (útil para debug)
 * await syncAndCategorizeUnifiedTransactionsForUser(userId, { verbose: true });
 */
export async function syncAndCategorizeUnifiedTransactionsForUser(
  userId: string,
  options: { verbose?: boolean } = {}
): Promise<void> {
  const { verbose = false } = options;

  try {
    if (verbose) {
      console.log(
        `🔄 [UnifiedSync] Iniciando sincronização para usuário ${userId}`
      );
    }

    // 1. Buscar transações do usuário (limitadas para performance)
    const accountTransactions = await prisma.transaction.findMany({
      where: { userId },
      include: {
        account: {
          include: {
            consent: {
              select: { organizationName: true },
            },
          },
        },
        User: {
          select: { cpf: true, name: true },
        },
      },
      orderBy: { transactionDateTime: "desc" },
      take: 5000, // Limitar para evitar problemas de memória
    });

    const creditCardTransactions = await prisma.creditCardTransaction.findMany({
      where: { userId },
      include: {
        creditCard: {
          include: {
            consent: {
              select: { organizationName: true },
            },
          },
        },
        user: {
          select: { cpf: true },
        },
      },
      orderBy: { transactionDateTime: "desc" },
      take: 5000, // Limitar para evitar problemas de memória
    });

    if (verbose) {
      console.log(
        `📊 [UnifiedSync] Encontradas ${accountTransactions.length} transações de conta e ${creditCardTransactions.length} de cartão`
      );
    }

    // 2. Transformar para formato unificado
    const unifiedTransactions = [
      ...accountTransactions.map(transformAccountTransaction),
      ...creditCardTransactions.map(transformCreditCardTransaction),
    ].filter(tx => tx.userId !== null && tx.userId !== undefined);

    if (unifiedTransactions.length === 0) {
      if (verbose) {
        console.log(`⏭️  [UnifiedSync] Nenhuma transação para processar`);
      }
      return;
    }

    // 3. Identificar pagamentos de fatura
    const transactionsWithBillPayments = processBillPayments(
      unifiedTransactions as BillPaymentTransaction[]
    );

    // 4. Identificar investimentos
    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    if (verbose) {
      const billPaymentCount = processedTransactions.filter(
        tx => tx.isBillPayment
      ).length;
      const investmentCount = processedTransactions.filter(
        tx => tx.isInvestment
      ).length;
      console.log(
        `💳 [UnifiedSync] Identificados ${billPaymentCount} pagamentos de fatura`
      );
      console.log(
        `💰 [UnifiedSync] Identificados ${investmentCount} investimentos`
      );
    }

    // 5. Categorizar transações (modo silencioso por padrão)
    const categorizationResult = await categorizeTransactionsBatch(
      processedTransactions,
      { verbose }
    );

    // 6. Adicionar categorias às transações
    const transactionsWithCategory = processedTransactions.map(tx => ({
      ...tx,
      category: categorizationResult.categoryMap.get(tx.transactionId) || null,
    }));

    // 7. Salvar/atualizar UnifiedTransactions em lotes
    const batchSize = 500;
    let createdCount = 0;
    let updatedCount = 0;

    for (let i = 0; i < transactionsWithCategory.length; i += batchSize) {
      const batch = transactionsWithCategory.slice(i, i + batchSize);

      // Usar createMany com skipDuplicates para inserções novas
      const createResult = await prisma.unifiedTransactions.createMany({
        data: batch,
        skipDuplicates: true,
      });
      createdCount += createResult.count;

      // Atualizar registros existentes (para atualizar categorias)
      for (const tx of batch) {
        const updateResult = await prisma.unifiedTransactions.updateMany({
          where: {
            transactionId: tx.transactionId,
            sourceType: tx.sourceType,
          },
          data: {
            category: tx.category,
            isBillPayment: tx.isBillPayment,
            isInvestment: tx.isInvestment,
            sameHolder: tx.sameHolder,
          },
        });
        if (updateResult.count > 0) {
          updatedCount += updateResult.count;
        }
      }
    }

    if (verbose) {
      console.log(
        `✅ [UnifiedSync] Sincronização completa: ${createdCount} criadas, ${updatedCount} atualizadas (${categorizationResult.stats.llmCalls} LLM calls, ${categorizationResult.stats.cacheHits} cache hits)`
      );
    }
  } catch (error) {
    console.error(
      `❌ [UnifiedSync] Erro na sincronização para usuário ${userId}:`,
      error
    );
    // Não propagar erro para não afetar o fluxo principal
  } finally {
    await prisma.$disconnect();
  }
}
