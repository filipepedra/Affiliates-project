#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

config();

const prisma = new PrismaClient();

async function checkPartieCnpjCpf() {
  try {
    console.log("🔍 Checking partieCnpjCpf field in UnifiedTransactions...\n");

    // Verificar se o campo existe no schema
    const sample = await prisma.unifiedTransactions.findFirst({
      select: {
        id: true,
        transactionName: true,
        partieCnpjCpf: true,
        partiePersonType: true,
        sourceType: true,
      },
      where: {
        partieCnpjCpf: { not: null },
      },
    });

    if (sample) {
      console.log("✅ Campo partieCnpjCpf EXISTE e funciona!");
      console.log("\nExemplo de registro:");
      console.log(JSON.stringify(sample, null, 2));
    } else {
      console.log("⚠️ No records with partieCnpjCpf found");
    }

    // Estatísticas
    const [total, comCnpj, semCnpj] = await Promise.all([
      prisma.unifiedTransactions.count(),
      prisma.unifiedTransactions.count({
        where: {
          partieCnpjCpf: { not: null },
        },
      }),
      prisma.unifiedTransactions.count({
        where: {
          partieCnpjCpf: null,
        },
      }),
    ]);

    console.log("\n📊 Stats:");
    console.log(`   Total transactions: ${total}`);
    console.log(`   Com partieCnpjCpf: ${comCnpj}`);
    console.log(`   Sem partieCnpjCpf: ${semCnpj}`);

    // Verificar campos do model
    console.log("\n📋 Available fields in Prisma Client:");
    const allFields = await prisma.unifiedTransactions.findFirst({
      select: {
        id: true,
        transactionName: true,
        partieCnpjCpf: true,
        partiePersonType: true,
      },
    });
    console.log("   Campos testados:", Object.keys(allFields || {}).join(", "));
  } catch (error) {
    console.error("❌ Error:", error);
    if (error instanceof Error) {
      console.error("   Message:", error.message);
      if (error.message.includes("partieCnpjCpf")) {
        console.error(
          "\n⚠️ The partieCnpjCpf field is not available in the Prisma Client!"
        );
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

checkPartieCnpjCpf();
