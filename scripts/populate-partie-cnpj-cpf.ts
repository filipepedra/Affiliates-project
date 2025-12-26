#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

async function populatePartieCnpjCpf() {
  try {
    console.log(
      "🔄 Populating partieCnpjCpf field in existing transactions..."
    );

    const result = await prisma.$executeRaw`
      UPDATE "UnifiedTransactions" ut
      SET "partieCnpjCpf" = t."partieCnpjCpf"
      FROM "Transaction" t
      WHERE ut."transactionId" = t."transactionId"
        AND ut."sourceType" = 'account'
        AND ut."partieCnpjCpf" IS NULL;
    `;

    console.log(`✅ partieCnpjCpf field populated in ${result} transactions`);
  } catch (error) {
    console.error("❌ Error populating field:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

populatePartieCnpjCpf();
