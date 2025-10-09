#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

async function deleteTransactionCategory() {
  try {
    console.log("🗑️ Deletando cache de categorização...");

    const result = await prisma.transactionCategory.deleteMany({});

    console.log(
      `✅ ${result.count} registros deletados da tabela TransactionCategory`
    );
    console.log(
      "💡 Na próxima execução do categorizador, ele recategorizará todas as transações"
    );
  } catch (error) {
    console.error("❌ Erro ao deletar registros:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

deleteTransactionCategory();
