#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { format, getDay } from "date-fns";
import {
  processBillPayments,
  type UnifiedTransaction as BillPaymentTransaction,
} from "../src/lib/bill-payment-identifier";
import {
  processInvestments,
  type UnifiedTransaction,
} from "../src/lib/investment-identifier";
import { categorizeTransactionsBatch } from "../src/lib/transactions/categorization/transaction-categorization-with-cache";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

/**
 * Função para normalizar CPF/CNPJ removendo caracteres especiais
 */
function normalizeDocument(document: string | null | undefined): string | null {
  if (!document) return null;
  return document.replace(/[^\d]/g, "");
}

/**
 * Função para normalizar texto: remove acentos, converte para maiúsculas, remove caracteres especiais
 */
function normalizeText(text: string | null | undefined): string | null {
  if (!text) return null;

  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Remove acentos
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ") // Remove caracteres especiais
    .replace(/\s+/g, " ") // Remove espaços múltiplos
    .trim();
}

/**
 * Função para verificar se o nome do usuário está presente no transactionName
 * Alternativa B: Parcial mas rigoroso - verifica se o primeiro nome + pelo menos um sobrenome estão presentes
 */
function checkNameInTransaction(
  userName: string | null | undefined,
  transactionName: string | null | undefined
): boolean {
  if (!userName || !transactionName) return false;

  const normalizedName = normalizeText(userName);
  const normalizedTransaction = normalizeText(transactionName);

  if (!normalizedName || !normalizedTransaction) return false;

  // Alternativa B: Parcial mas rigoroso (nome + sobrenome mínimo)
  const nameParts = normalizedName.split(" ").filter(part => part.length > 0);

  // Precisa ter pelo menos 2 partes (nome + sobrenome)
  if (nameParts.length < 2) return false;

  // Verifica se o primeiro nome + pelo menos um sobrenome estão presentes
  const firstName = nameParts[0];
  const hasFirstName = normalizedTransaction.includes(firstName);

  if (!hasFirstName) return false;

  // Verifica se pelo menos um sobrenome está presente
  const hasLastName = nameParts
    .slice(1)
    .some(lastName => normalizedTransaction.includes(lastName));

  return hasLastName;
}

/**
 * Função para verificar se a transação é entre contas do mesmo titular
 * Verifica por CPF ou por nome completo no transactionName
 */
function isSameHolder(
  userCpf: string | null | undefined,
  partieCnpjCpf: string | null | undefined,
  userName?: string | null,
  transactionName?: string | null
): boolean {
  // Verificação por CPF (atual)
  if (userCpf && partieCnpjCpf) {
    const normalizedUserCpf = normalizeDocument(userCpf);
    const normalizedPartieCpf = normalizeDocument(partieCnpjCpf);

    if (
      normalizedUserCpf &&
      normalizedPartieCpf &&
      normalizedUserCpf === normalizedPartieCpf
    ) {
      return true;
    }
  }

  // Verificação por nome completo
  if (userName && transactionName) {
    return checkNameInTransaction(userName, transactionName);
  }

  return false;
}

/**
 * Função para determinar a data mais relevante para análise
 * Opção 1: Para compras parceladas, usar billPostDate; senão, usar transactionDateTime
 */
function getTransactionDate(
  transactionDateTime: Date,
  billPostDate: Date | null,
  paymentType: string | null
): Date {
  // Para compras parceladas, usar data da fatura se disponível
  if (paymentType === "A_PRAZO" && billPostDate) {
    return billPostDate;
  }

  // Para compras à vista ou sem data de fatura, usar data da transação
  return transactionDateTime;
}

/**
 * Transforma transação de conta para formato unificado
 */
function transformAccountTransaction(tx: any): UnifiedTransaction {
  const transactionDate = getTransactionDate(
    tx.transactionDateTime,
    null, // Contas não têm billPostDate
    null // Contas não têm paymentType
  );

  const sameHolder = isSameHolder(
    tx.User?.cpf,
    tx.partieCnpjCpf,
    tx.User?.name,
    tx.transactionName
  );

  // Para transações de conta, usar o partiePersonType do Open Finance
  const partiePersonType = tx.partiePersonType || null;

  return {
    sourceType: "account",
    transactionId: tx.transactionId,
    transactionName: tx.transactionName,
    amount: tx.amount,
    currency: tx.currency || "BRL",
    transactionDate,
    transactionDateTime: tx.transactionDateTime,
    creditDebitType: tx.creditDebitType,
    transactionType: "PAGAMENTO", // Contas sempre são pagamentos
    paymentType: null,
    payeeMcc: null,
    chargeNumber: null,
    chargeIdentificator: null,
    otherCreditsType: null,
    feeType: null,
    isInstallment: false,
    userId: tx.userId,
    accountId: tx.accountId,
    bankName: tx.account?.consent?.organizationName || null,
    sameHolder,
    partiePersonType,
    monthYear: format(transactionDate, "yyyy-MM"),
    dayOfWeek: getDay(transactionDate) + 1, // 1-7 (domingo = 1)
    amountAbs: Math.abs(tx.amount),
    isBillPayment: false, // Será calculado posteriormente
    isInvestment: false, // Será calculado posteriormente
  };
}

/**
 * Transforma transação de cartão de crédito para formato unificado
 */
function transformCreditCardTransaction(tx: any): UnifiedTransaction {
  const transactionDate = getTransactionDate(
    tx.transactionDateTime,
    tx.billPostDate,
    tx.paymentType
  );

  // Determinar se é parcelado
  const isInstallment = Boolean(
    tx.paymentType === "A_PRAZO" ||
      tx.otherCreditsType === "PARCELAMENTO_FATURA" ||
      (tx.chargeNumber && tx.chargeNumber > 1)
  );

  // Transações de cartão não têm partieCnpjCpf, então sameHolder é sempre false
  const sameHolder = false;

  // Transações de cartão são sempre para pessoa jurídica (estabelecimentos comerciais)
  const partiePersonType = "PESSOA_JURIDICA";

  return {
    sourceType: "credit_card",
    transactionId: tx.transactionId,
    transactionName: tx.transactionName,
    amount: tx.amount,
    currency: tx.currency || "BRL",
    transactionDate,
    transactionDateTime: tx.transactionDateTime,
    creditDebitType: tx.creditDebitType,
    transactionType: tx.transactionType,
    paymentType: tx.paymentType,
    payeeMcc: tx.payeeMCC,
    chargeNumber: tx.chargeNumber,
    chargeIdentificator: tx.chargeIdentificator,
    otherCreditsType: tx.otherCreditsType,
    feeType: tx.feeType,
    isInstallment,
    userId: tx.userId,
    accountId: tx.creditCardAccountId,
    bankName: tx.creditCard?.consent?.organizationName || null,
    sameHolder,
    partiePersonType,
    monthYear: format(transactionDate, "yyyy-MM"),
    dayOfWeek: getDay(transactionDate) + 1, // 1-7 (domingo = 1)
    amountAbs: Math.abs(tx.amount),
    isBillPayment: false, // Será calculado posteriormente
    isInvestment: false, // Será calculado posteriormente
  };
}

/**
 * Função principal para sincronizar transações unificadas
 */
async function syncUnifiedTransactions() {
  console.log("🔄 Iniciando sincronização de transações unificadas...");

  try {
    // 1. Buscar todas as transações de conta
    console.log("📥 Buscando transações de conta...");
    const accountTransactions = await prisma.transaction.findMany({
      include: {
        account: {
          include: {
            consent: {
              select: {
                organizationName: true,
              },
            },
          },
        },
        User: {
          select: {
            cpf: true,
            name: true,
          },
        },
      },
    });

    // 2. Buscar todas as transações de cartão de crédito
    console.log("💳 Buscando transações de cartão de crédito...");
    const creditCardTransactions = await prisma.creditCardTransaction.findMany({
      include: {
        creditCard: {
          include: {
            consent: {
              select: {
                organizationName: true,
              },
            },
          },
        },
        user: {
          select: {
            cpf: true,
          },
        },
      },
    });

    console.log(
      `📊 Encontradas ${accountTransactions.length} transações de conta`
    );
    console.log(
      `💳 Encontradas ${creditCardTransactions.length} transações de cartão`
    );

    // 3. Transformar dados
    console.log("🔄 Transformando dados...");
    const unifiedTransactions = [
      ...accountTransactions.map(transformAccountTransaction),
      ...creditCardTransactions.map(transformCreditCardTransaction),
    ].filter(tx => tx.userId !== null && tx.userId !== undefined);

    // 4. Identificar pagamentos de fatura
    console.log("💳 Identificando pagamentos de fatura...");
    const transactionsWithBillPayments = processBillPayments(
      unifiedTransactions as BillPaymentTransaction[]
    );

    // Contar quantos pagamentos de fatura foram identificados
    const identifiedBillPaymentCount = transactionsWithBillPayments.filter(
      tx => tx.isBillPayment
    ).length;
    console.log(
      `📊 Identificados ${identifiedBillPaymentCount} pagamentos de fatura`
    );

    // 5. Identificar investimentos
    console.log("💰 Identificando investimentos...");
    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    // Contar quantos investimentos foram identificados
    const identifiedInvestmentCount = processedTransactions.filter(
      tx => tx.isInvestment
    ).length;
    console.log(`📊 Identificados ${identifiedInvestmentCount} investimentos`);

    // 6. Categorizar transações (modo verbose para ver progresso)
    const categorizationResult = await categorizeTransactionsBatch(
      processedTransactions,
      { verbose: true } // Modo detalhado para script manual
    );

    // Adicionar categorias às transações
    const transactionsWithCategory = processedTransactions.map(tx => ({
      ...tx,
      category: categorizationResult.categoryMap.get(tx.transactionId) || null,
    }));

    // 7. Limpar tabela existente (para recriar)
    console.log("🗑️ Limpando tabela existente...");
    await prisma.unifiedTransactions.deleteMany({});

    // 8. Inserir dados unificados
    console.log("💾 Inserindo transações unificadas...");

    // Inserir em lotes para evitar problemas de memória
    const batchSize = 1000;
    for (let i = 0; i < transactionsWithCategory.length; i += batchSize) {
      const batch = transactionsWithCategory.slice(i, i + batchSize);
      await prisma.unifiedTransactions.createMany({
        data: batch,
        skipDuplicates: true,
      });
      console.log(
        `📦 Inserido lote ${Math.floor(i / batchSize) + 1}/${Math.ceil(transactionsWithCategory.length / batchSize)}`
      );
    }

    console.log(
      `✅ Sincronização concluída! ${transactionsWithCategory.length} transações processadas`
    );

    // 6. Estatísticas
    const stats = await prisma.unifiedTransactions.groupBy({
      by: ["sourceType"],
      _count: {
        id: true,
      },
    });

    // Estatísticas de pagamentos de fatura usando query direta
    const billPaymentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isBillPayment" = true
    `) as [{ count: bigint }];
    const nonBillPaymentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isBillPayment" = false
    `) as [{ count: bigint }];

    // Estatísticas de investimentos usando query direta
    const investmentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isInvestment" = true
    `) as [{ count: bigint }];
    const nonInvestmentCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "isInvestment" = false
    `) as [{ count: bigint }];

    console.log("📈 Estatísticas:");
    stats.forEach(stat => {
      console.log(`  ${stat.sourceType}: ${stat._count.id} transações`);
    });

    console.log("💳 Pagamentos de fatura:");
    console.log(`  Sim: ${Number(billPaymentCount[0].count)} transações`);
    console.log(`  Não: ${Number(nonBillPaymentCount[0].count)} transações`);

    console.log("💰 Investimentos:");
    console.log(`  Sim: ${Number(investmentCount[0].count)} transações`);
    console.log(`  Não: ${Number(nonInvestmentCount[0].count)} transações`);

    // Estatísticas de categorização usando query direta
    const categorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NOT NULL
    `) as [{ count: bigint }];
    const notCategorizedCount = (await prisma.$queryRaw`
      SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "category" IS NULL
    `) as [{ count: bigint }];

    console.log("🏷️ Categorização:");
    console.log(
      `  Categorizadas: ${Number(categorizedCount[0].count)} transações`
    );
    console.log(
      `  Não categorizadas: ${Number(notCategorizedCount[0].count)} transações`
    );
  } catch (error) {
    console.error("❌ Erro na sincronização:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  syncUnifiedTransactions()
    .then(() => {
      console.log("🎉 Sincronização finalizada com sucesso!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Erro fatal:", error);
      process.exit(1);
    });
}

export { syncUnifiedTransactions };
