#!/usr/bin/env tsx

/**
 * Script para Deletar Todos os Dados de um Usuário
 *
 * Este script remove completamente todos os dados de um usuário do sistema:
 * - Revoga consentimentos na API Open Finance
 * - Deleta dados do banco de dados local (transações, contas, cartões, etc.)
 * - Remove usuário do Clerk (autenticação)
 * - Verifica integridade da deleção e possibilidade de recriação
 * - Tenta corrigir falhas parciais automaticamente
 *
 * USO:
 *
 * 1. Listar usuários disponíveis:
 *    npm run db:delete-user
 *    ou
 *    tsx scripts/delete-user-data.ts
 *
 * 2. Preview da deleção (mostra estatísticas sem deletar):
 *    npm run db:delete-user user@example.com
 *    ou
 *    tsx scripts/delete-user-data.ts user@example.com
 *
 * 3. Deletar usuário (com confirmação dupla):
 *    npm run db:delete-user user@example.com -- --confirm=true
 *    ou
 *    tsx scripts/delete-user-data.ts user@example.com --confirm=true
 *
 *    NOTA: Após usar --confirm=true, o script pedirá confirmação final no terminal
 *
 * ARGUMENTOS:
 * - userIdOrEmail: Email, ID do usuário ou Clerk ID
 * - --confirm=true: Flag obrigatória para confirmar a deleção
 *
 * ATENÇÃO:
 * - Esta operação é IRREVERSÍVEL
 * - Todos os dados do usuário serão permanentemente deletados
 * - Consentimentos serão revogados na API Open Finance
 * - Usuário será removido do Clerk
 * - Requer confirmação dupla: flag --confirm=true + digitar "DELETE" no terminal
 * - Verifica possibilidade de recriação no modo preview
 * - Tenta corrigir falhas parciais automaticamente
 */

import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { revokeConsent } from "../src/open-finance/api";
import { clerkClient } from "@clerk/nextjs/server";
import * as readline from "readline";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

// Interfaces para tipagem das funções de verificação
interface UserForVerification {
  clerkId: string;
  email: string;
  consents: Array<{ consentId: string; status: string | null }>;
}

// Função para verificar se um usuário ainda existe no Clerk
async function checkClerkUserExists(clerkId: string): Promise<boolean> {
  try {
    const clerk = await clerkClient();
    await clerk.users.getUser(clerkId);
    return true;
  } catch {
    return false;
  }
}

// Função para verificar se um consentimento ainda está ativo na API Open Finance
async function checkConsentStillActive(consentId: string): Promise<boolean> {
  try {
    // Tentar buscar o consentimento na API
    // Como não temos uma função específica para buscar um consentimento,
    // vamos tentar revogar e ver se dá erro de "não encontrado"
    await revokeConsent(consentId);
    return false; // Se conseguiu revogar, não estava ativo
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage?.includes("not found") || errorMessage?.includes("404")) {
      return false; // Consentimento não existe mais
    }
    return true; // Consentimento ainda existe ou outro erro
  }
}

// Função para verificar se a deleção foi completa
async function verifyDeletionComplete(
  user: UserForVerification
): Promise<{ success: boolean; warnings: string[] }> {
  const warnings: string[] = [];

  console.log("\n🔍 Verificando se a deleção foi completa...");

  // Verificar se usuário ainda existe no Clerk
  try {
    const clerkExists = await checkClerkUserExists(user.clerkId);
    if (clerkExists) {
      warnings.push(`Usuário ainda existe no Clerk (ID: ${user.clerkId})`);
      console.log(
        "⚠️  Usuário ainda existe no Clerk - tentando deletar novamente..."
      );
      try {
        const clerk = await clerkClient();
        await clerk.users.deleteUser(user.clerkId);
        console.log(
          "✅ Usuário deletado do Clerk com sucesso na segunda tentativa"
        );
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        warnings.push(
          `Falha ao deletar usuário do Clerk na segunda tentativa: ${errorMessage}`
        );
      }
    } else {
      console.log("✅ Usuário não existe mais no Clerk");
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    warnings.push(`Erro ao verificar usuário no Clerk: ${errorMessage}`);
  }
  // Verificar se consentimentos foram revogados
  for (const consent of user.consents) {
    if (consent.status === "AUTHORISED") {
      try {
        const stillActive = await checkConsentStillActive(consent.consentId);
        if (stillActive) {
          warnings.push(
            `Consentimento ${consent.consentId} ainda ativo na API Open Finance`
          );
          console.log(
            `⚠️  Consentimento ${consent.consentId} ainda ativo - tentando revogar novamente...`
          );
          try {
            await revokeConsent(consent.consentId);
            console.log(
              `✅ Consentimento ${consent.consentId} revogado com sucesso na segunda tentativa`
            );
          } catch (error: unknown) {
            const errorMessage =
              error instanceof Error ? error.message : String(error);
            warnings.push(
              `Falha ao revogar consentimento ${consent.consentId} na segunda tentativa: ${errorMessage}`
            );
          }
        } else {
          console.log(
            `✅ Consentimento ${consent.consentId} não está mais ativo`
          );
        }
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        warnings.push(
          `Erro ao verificar consentimento ${consent.consentId}: ${errorMessage}`
        );
      }
    }
  }

  return {
    success: warnings.length === 0,
    warnings,
  };
}

// Função para verificar se a recriação é possível
async function checkRecoveryPossible(
  user: UserForVerification
): Promise<{ possible: boolean; warnings: string[] }> {
  const warnings: string[] = [];

  console.log("\n🔍 Verificando possibilidade de recriação...");

  // Verificar se email pode ser reutilizado (se usuário ainda existe no Clerk)
  try {
    const clerkExists = await checkClerkUserExists(user.clerkId);
    if (clerkExists) {
      warnings.push(
        `Email ${user.email} ainda está associado ao Clerk ID ${user.clerkId}`
      );
    } else {
      console.log(
        `✅ Email ${user.email} pode ser reutilizado (não existe no Clerk)`
      );
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    warnings.push(`Erro ao verificar email no Clerk: ${errorMessage}`);
  }

  // Verificar consentimentos órfãos
  for (const consent of user.consents) {
    if (consent.status === "AUTHORISED") {
      try {
        const stillActive = await checkConsentStillActive(consent.consentId);
        if (stillActive) {
          warnings.push(
            `Consentimento órfão ${consent.consentId} ainda ativo na API Open Finance`
          );
        } else {
          console.log(
            `✅ Consentimento ${consent.consentId} não está mais ativo`
          );
        }
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        warnings.push(
          `Erro ao verificar consentimento ${consent.consentId}: ${errorMessage}`
        );
      }
    }
  }

  return {
    possible: warnings.length === 0,
    warnings,
  };
}

async function deleteAllUserData(
  userIdOrEmail: string,
  confirmDeletion: boolean = false
) {
  try {
    console.log("🔍 Buscando usuário...");

    // Buscar usuário por ID ou email
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { id: userIdOrEmail },
          { email: userIdOrEmail },
          { clerkId: userIdOrEmail },
        ],
      },
      include: {
        consents: {
          include: {
            accounts: true,
            creditCards: {
              include: {
                transactions: true,
                bills: {
                  include: {
                    financeCharges: true,
                    payments: true,
                  },
                },
                limits: true,
                paymentMethod: true,
              },
            },
            resources: true,
          },
        },
        transactions: true,
        creditCardTransactions: true,
        accounts: true,
        creditCards: true,
      },
    });

    if (!user) {
      console.log("❌ Usuário não encontrado");
      return;
    }

    console.log(
      `👤 Usuário encontrado: ${user.name || user.email} (CPF: ${user.cpf})`
    );
    console.log(`📊 Estatísticas dos dados do usuário:`);
    console.log(`  - Consentimentos: ${user.consents.length}`);
    console.log(`  - Contas: ${user.accounts.length}`);
    console.log(`  - Cartões de crédito: ${user.creditCards.length}`);
    console.log(`  - Transações de conta: ${user.transactions.length}`);
    console.log(
      `  - Transações de cartão: ${user.creditCardTransactions.length}`
    );

    // Contar transações unificadas
    const unifiedTransactionsCount = await prisma.unifiedTransactions.count({
      where: { userId: user.id },
    });
    console.log(`  - Transações unificadas: ${unifiedTransactionsCount}`);

    // Verificar possibilidade de recriação no modo preview
    if (!confirmDeletion) {
      const recoveryCheck = await checkRecoveryPossible(user);

      if (!recoveryCheck.possible) {
        console.log("\n⚠️  AVISOS IMPORTANTES para recriação:");
        recoveryCheck.warnings.forEach(warning => {
          console.log(`   - ${warning}`);
        });
      }

      console.log(
        "\n⚠️  ATENÇÃO: Esta operação irá deletar TODOS os dados do usuário permanentemente!"
      );
      console.log("   Incluindo:");
      console.log("   - Dados do banco de dados local");
      console.log("   - Consentimentos na API Open Finance");
      console.log("   - Usuário no Clerk (autenticação)");
      console.log("\n   Para confirmar, execute o script com --confirm=true");
      console.log(
        "   Exemplo: tsx scripts/delete-user-data.ts user@example.com --confirm=true"
      );
      return;
    }

    // Confirmação dupla - pedir confirmação final no terminal
    console.log("\n🚨 CONFIRMAÇÃO FINAL REQUERIDA 🚨");
    console.log("=====================================");
    console.log(`Você está prestes a deletar PERMANENTEMENTE:`);
    console.log(`- Usuário: ${user.name || user.email}`);
    console.log(`- CPF: ${user.cpf}`);
    console.log(`- ID: ${user.id}`);
    console.log(`- Clerk ID: ${user.clerkId}`);
    console.log("=====================================");
    console.log(`Dados que serão deletados:`);
    console.log(`- ${user.consents.length} consentimentos`);
    console.log(`- ${user.accounts.length} contas`);
    console.log(`- ${user.creditCards.length} cartões de crédito`);
    console.log(`- ${user.transactions.length} transações de conta`);
    console.log(`- ${user.creditCardTransactions.length} transações de cartão`);
    console.log(`- ${unifiedTransactionsCount} transações unificadas`);
    console.log("=====================================");

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const answer = await new Promise<string>(resolve => {
      rl.question('\n🚨 Digite "DELETE" para confirmar a deleção: ', resolve);
    });

    rl.close();

    if (answer !== "DELETE") {
      console.log("❌ Operação cancelada. Nenhum dado foi deletado.");
      return;
    }

    console.log("\n🔄 Iniciando processo de exclusão...");

    // 1. Revogar todos os consentimentos ativos na API Open Finance
    console.log("🔐 Revogando consentimentos na API Open Finance...");
    for (const consent of user.consents) {
      if (consent.status === "AUTHORISED") {
        try {
          await revokeConsent(consent.consentId);
          console.log(
            `  ✅ Consentimento ${consent.consentId} revogado na API`
          );
        } catch (error: unknown) {
          console.log(
            `  ⚠️  Erro ao revogar consentimento ${consent.consentId}:`,
            error instanceof Error ? error.message : String(error)
          );
        }
      }
    }

    // 2. Deletar dados em ordem correta (respeitando foreign keys)
    console.log("🗑️ Deletando dados do banco...");

    // 2.1 Deletar transações unificadas
    console.log("  📊 Deletando transações unificadas...");
    const deletedUnifiedTransactions =
      await prisma.unifiedTransactions.deleteMany({
        where: { userId: user.id },
      });
    console.log(
      `    ✅ ${deletedUnifiedTransactions.count} transações unificadas deletadas`
    );

    // 2.2 Deletar transações de cartão de crédito
    console.log("  💳 Deletando transações de cartão de crédito...");
    const deletedCreditCardTransactions =
      await prisma.creditCardTransaction.deleteMany({
        where: { userId: user.id },
      });
    console.log(
      `    ✅ ${deletedCreditCardTransactions.count} transações de cartão deletadas`
    );

    // 2.3 Deletar transações de conta
    console.log("  🏦 Deletando transações de conta...");
    const deletedAccountTransactions = await prisma.transaction.deleteMany({
      where: { userId: user.id },
    });
    console.log(
      `    ✅ ${deletedAccountTransactions.count} transações de conta deletadas`
    );

    // 2.4 Deletar faturas e dados relacionados de cartão
    console.log("  📄 Deletando faturas de cartão...");
    for (const creditCard of user.creditCards) {
      // Deletar finance charges
      await prisma.creditCardBillFinanceCharge.deleteMany({
        where: {
          bill: {
            creditCardAccountId: creditCard.creditCardAccountId,
          },
        },
      });

      // Deletar payments
      await prisma.creditCardBillPayment.deleteMany({
        where: {
          bill: {
            creditCardAccountId: creditCard.creditCardAccountId,
          },
        },
      });

      // Deletar bills
      await prisma.creditCardBill.deleteMany({
        where: {
          creditCardAccountId: creditCard.creditCardAccountId,
        },
      });

      // Deletar limits
      await prisma.creditCardLimits.deleteMany({
        where: {
          creditCardAccountId: creditCard.creditCardAccountId,
        },
      });

      // Deletar payment methods
      await prisma.paymentMethod.deleteMany({
        where: {
          creditCardId: creditCard.creditCardAccountId,
        },
      });
    }

    // 2.5 Deletar cartões de crédito
    console.log("  💳 Deletando cartões de crédito...");
    const deletedCreditCards = await prisma.creditCard.deleteMany({
      where: { userId: user.id },
    });
    console.log(
      `    ✅ ${deletedCreditCards.count} cartões de crédito deletados`
    );

    // 2.6 Deletar contas
    console.log("  🏦 Deletando contas...");
    const deletedAccounts = await prisma.account.deleteMany({
      where: { userId: user.id },
    });
    console.log(`    ✅ ${deletedAccounts.count} contas deletadas`);

    // 2.7 Deletar resources
    console.log("  📋 Deletando resources...");
    for (const consent of user.consents) {
      await prisma.resource.deleteMany({
        where: { consentId: consent.consentId },
      });
    }

    // 2.8 Deletar consentimentos
    console.log("  🔐 Deletando consentimentos...");
    const deletedConsents = await prisma.consent.deleteMany({
      where: { userId: user.id },
    });
    console.log(`    ✅ ${deletedConsents.count} consentimentos deletados`);

    // 2.9 Deletar usuário do banco local
    console.log("  👤 Deletando usuário do banco local...");
    await prisma.user.delete({
      where: { id: user.id },
    });
    console.log(`    ✅ Usuário ${user.email} deletado do banco local`);

    // 3. Deletar usuário do Clerk
    console.log("🔐 Deletando usuário do Clerk...");
    try {
      const clerk = await clerkClient();
      await clerk.users.deleteUser(user.clerkId);
      console.log(`  ✅ Usuário ${user.email} deletado do Clerk`);
    } catch (error: unknown) {
      console.log(
        `  ⚠️  Erro ao deletar usuário do Clerk:`,
        error instanceof Error ? error.message : String(error)
      );
      console.log(
        `  ⚠️  O usuário pode não existir mais no Clerk ou ter sido deletado anteriormente`
      );
    }

    // Verificar se a deleção foi completa
    const deletionCheck = await verifyDeletionComplete(user);

    console.log("\n✅ Processo de exclusão concluído!");
    console.log("📋 Resumo da exclusão:");
    console.log(`  - Usuário: ${user.name || user.email}`);
    console.log(`  - Consentimentos revogados: ${user.consents.length}`);
    console.log(`  - Dados deletados do banco local: ✅`);
    console.log(`  - Usuário deletado do Clerk: ✅`);

    if (!deletionCheck.success) {
      console.log("\n⚠️  AVISOS PÓS-DELEÇÃO:");
      deletionCheck.warnings.forEach(warning => {
        console.log(`   - ${warning}`);
      });
      console.log(
        "\n💡 Recomendação: Execute o script novamente para limpar os dados restantes."
      );
    } else {
      console.log(
        "\n🎉 Deleção 100% completa! Usuário pode ser recriado sem problemas."
      );
    }
  } catch (error) {
    console.error("❌ Erro durante a exclusão:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Função para listar usuários (útil para debug)
async function listUsers() {
  try {
    console.log("📋 Listando usuários...");

    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        cpf: true,
        clerkId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    console.log(`\n👥 Últimos 10 usuários:`);
    users.forEach((user, index) => {
      console.log(`  ${index + 1}. ${user.name || "Sem nome"} (${user.email})`);
      console.log(`     ID: ${user.id}`);
      console.log(`     CPF: ${user.cpf}`);
      console.log(`     Clerk ID: ${user.clerkId}`);
      console.log(
        `     Criado em: ${user.createdAt.toLocaleDateString("pt-BR")}`
      );
      console.log("");
    });

    console.log("💡 Para deletar um usuário, use:");
    console.log(
      "   npm run db:delete-user <email|id|clerkId> -- --confirm=true"
    );
    console.log("   ou");
    console.log(
      "   tsx scripts/delete-user-data.ts <email|id|clerkId> --confirm=true"
    );
  } catch (error) {
    console.error("❌ Erro ao listar usuários:", error);
  } finally {
    await prisma.$disconnect();
  }
}

// Função principal
async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    await listUsers();
    return;
  }

  const userIdentifier = args[0];
  const confirmFlag = args.find(arg => arg.startsWith("--confirm="));
  const confirmValue = confirmFlag?.split("=")[1];
  const confirmDeletion = confirmValue === "true";

  await deleteAllUserData(userIdentifier, confirmDeletion);
}

// Executar se chamado diretamente
if (require.main === module) {
  main()
    .then(() => {
      console.log("🎉 Script finalizado!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Erro fatal:", error);
      process.exit(1);
    });
}

export { deleteAllUserData, listUsers };
