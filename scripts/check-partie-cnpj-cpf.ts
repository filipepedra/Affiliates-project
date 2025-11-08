#!/usr/bin/env tsx

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

config();

const prisma = new PrismaClient();

async function checkPartieCnpjCpf() {
  try {
    console.log("🔍 Verificando campo partieCnpjCpf no UnifiedTransactions...\n");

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
      console.log("⚠️ Nenhum registro com partieCnpjCpf encontrado");
    }

    // Estatísticas
    const [total, comCnpj, semCnpj] = await Promise.all([
      prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(*) as count FROM "UnifiedTransactions"
      `,
      prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "partieCnpjCpf" IS NOT NULL
      `,
      prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(*) as count FROM "UnifiedTransactions" WHERE "partieCnpjCpf" IS NULL
      `,
    ]);

    console.log("\n📊 Estatísticas:");
    console.log(`   Total de transações: ${total[0].count}`);
    console.log(`   Com partieCnpjCpf: ${comCnpj[0].count}`);
    console.log(`   Sem partieCnpjCpf: ${semCnpj[0].count}`);

    // Verificar campos do model
    console.log("\n📋 Campos disponíveis no Prisma Client:");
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
    console.error("❌ Erro:", error);
    if (error instanceof Error) {
      console.error("   Mensagem:", error.message);
      if (error.message.includes("partieCnpjCpf")) {
        console.error("\n⚠️ O campo partieCnpjCpf não está disponível no Prisma Client!");
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

checkPartieCnpjCpf();

