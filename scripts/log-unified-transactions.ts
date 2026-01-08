#!/usr/bin/env tsx

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Script para logar e analisar dados da tabela UnifiedTransactions
 */
async function logUnifiedTransactions() {
  console.log("📊 Analyzing UnifiedTransactions table data...\n");

  try {
    // 1. Contar total de transações
    const totalCount = await prisma.unifiedTransactions.count();
    console.log(`📊 Total transactions: ${totalCount}`);

    // 2. Contar por tipo de fonte
    const bySource = await prisma.unifiedTransactions.groupBy({
      by: ["sourceType"],
      _count: { id: true },
    });
    console.log("\n📈 Por tipo de fonte:");
    bySource.forEach(stat => {
      console.log(`  ${stat.sourceType}: ${stat._count.id} transactions`);
    });

    // 3. Contar parcelamentos
    const installmentCount = await prisma.unifiedTransactions.count({
      where: { isInstallment: true },
    });
    console.log(`\n💳 Installment transactions: ${installmentCount}`);

    // 4. Exemplos de transações parceladas
    console.log("\n🔍 Installment transaction examples:");
    const installmentExamples = await prisma.unifiedTransactions.findMany({
      where: { isInstallment: true },
      take: 5,
      select: {
        transactionName: true,
        amount: true,
        paymentType: true,
        chargeNumber: true,
        transactionDate: true,
        sourceType: true,
      },
    });
    installmentExamples.forEach(tx => {
      console.log(
        `  ${tx.sourceType} | ${tx.transactionName} | R$ ${tx.amount} | ${tx.paymentType} | Parcela ${tx.chargeNumber} | ${tx.transactionDate.toLocaleDateString()}`
      );
    });

    // 5. Gastos por mês (últimos 6 meses)
    console.log("\n📅 Spend by month (last 6 months):");
    const monthlySpending = await prisma.unifiedTransactions.groupBy({
      by: ["monthYear"],
      where: {
        creditDebitType: "DEBITO",
        transactionDate: {
          gte: new Date("2024-03-01"),
        },
      },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { monthYear: "desc" },
    });
    monthlySpending.forEach(month => {
      const total = month._sum.amount || 0;
      const count = month._count.id;
      console.log(
        `  ${month.monthYear}: R$ ${total.toFixed(2)} (${count} transações)`
      );
    });

    // 6. Top 5 estabelecimentos por valor
    console.log("\n🏪 Top 5 estabelecimentos por valor:");
    const topMerchants = await prisma.unifiedTransactions.groupBy({
      by: ["transactionName"],
      where: {
        creditDebitType: "DEBITO",
        transactionDate: {
          gte: new Date("2024-09-01"),
        },
      },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: "desc" } },
      take: 5,
    });
    topMerchants.forEach((merchant, index) => {
      const total = merchant._sum.amount || 0;
      const count = merchant._count.id;
      console.log(
        `  ${index + 1}. ${merchant.transactionName}: R$ ${total.toFixed(2)} (${count} transações)`
      );
    });

    // 7. Análise de parcelamentos por mês
    console.log("\n💳 Installments analysis by month:");
    const installmentByMonth = await prisma.unifiedTransactions.groupBy({
      by: ["monthYear"],
      where: {
        isInstallment: true,
        transactionDate: {
          gte: new Date("2024-09-01"),
        },
      },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { monthYear: "desc" },
    });
    installmentByMonth.forEach(month => {
      const total = month._sum.amount || 0;
      const count = month._count.id;
      console.log(
        `  ${month.monthYear}: R$ ${total.toFixed(2)} (${count} parcelamentos)`
      );
    });

    // 8. Teste de query complexa: gastos por dia da semana
    console.log("\n📊 Spend by day of the week:");
    const spendingByDay = await prisma.unifiedTransactions.groupBy({
      by: ["dayOfWeek"],
      where: {
        creditDebitType: "DEBITO",
        transactionDate: {
          gte: new Date("2024-09-01"),
        },
      },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { dayOfWeek: "asc" },
    });

    const dayNames = [
      "Domingo",
      "Segunda",
      "Terça",
      "Quarta",
      "Quinta",
      "Sexta",
      "Sábado",
    ];
    spendingByDay.forEach(day => {
      const total = day._sum.amount || 0;
      const count = day._count.id;
      const dayName = dayNames[day.dayOfWeek - 1];
      console.log(
        `  ${dayName}: R$ ${total.toFixed(2)} (${count} transactions)`
      );
    });

    console.log("\n✅ Analysis completed successfully!");
  } catch (error) {
    console.error("❌ Error during analysis:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  logUnifiedTransactions()
    .then(() => {
      console.log("🎉 Analysis finished!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Fatal error:", error);
      process.exit(1);
    });
}

export { logUnifiedTransactions };
