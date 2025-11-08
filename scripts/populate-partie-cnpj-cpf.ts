#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

async function populatePartieCnpjCpf() {
  try {
    console.log("🔄 Populando campo partieCnpjCpf em transações existentes...");

    const result = await prisma.$executeRaw`
      UPDATE "UnifiedTransactions" ut
      SET "partieCnpjCpf" = t."partieCnpjCpf"
      FROM "Transaction" t
      WHERE ut."transactionId" = t."transactionId"
        AND ut."sourceType" = 'account'
        AND ut."partieCnpjCpf" IS NULL;
    `;

    console.log(`✅ Campo partieCnpjCpf populado em ${result} transações`);
  } catch (error) {
    console.error("❌ Erro ao popular campo:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

populatePartieCnpjCpf();

