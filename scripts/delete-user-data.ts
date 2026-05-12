#!/usr/bin/env tsx

/**
 * Script para Deletar Todos os Dados de um Usuário
 *
 * Este script remove completamente todos os dados de um usuário do sistema:
 * - Revoga consentimentos na API Open Finance
 * - Limpa cache de tokens específicos para evitar erros 401
 * - Deleta dados do banco de dados local (transações, contas, cartões, etc.)
 * - Mantém o CPF do usuário para reconexão futura
 * - Deleta usuário no Clerk — o mesmo e-mail precisa se recadastrar do zero
 *
 * USO:
 *
 * 1. Listar usuários disponíveis:
 *    npm run db:delete-user-data
 *    ou
 *    tsx scripts/delete-user-data.ts
 *
 * 2. Preview da deleção (mostra estatísticas sem deletar):
 *    npm run db:delete-user-data user@example.com
 *    ou
 *    tsx scripts/delete-user-data.ts user@example.com
 *
 * 3. Deletar dados do usuário (com confirmação dupla):
 *    npm run db:delete-user-data user@example.com -- --confirm=true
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
 * - O CPF do usuário será mantido (campo global)
 * - Consentimentos serão revogados na API Open Finance
 * - Usuário será deletado do Clerk — o mesmo e-mail deve se recadastrar do zero
 * - Requer confirmação dupla: flag --confirm=true + digitar "DELETE" no terminal
 *
 * APÓS A DELEÇÃO:
 * - Usuário NÃO pode fazer login novamente com o mesmo e-mail
 * - Para voltar a usar o Teller, precisa criar uma nova conta do zero
 */

import { config } from "dotenv";
import { createClerkClient } from "@clerk/backend";
import { isClerkAPIResponseError } from "@clerk/shared/error";
import { PrismaClient } from "@prisma/client";
import { revokeConsent } from "../src/open-finance/api";
import { openFinanceTokenManager } from "../src/open-finance/openFinanceTokenManager";
import * as readline from "readline";

// Carregar variáveis de ambiente
config();

const prisma = new PrismaClient();

function getClerkClient() {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey) throw new Error("CLERK_SECRET_KEY is not configured.");
  return createClerkClient({ secretKey });
}

function maskCpf(cpf: string | null | undefined) {
  const digits = cpf?.replace(/\D/g, "") ?? "";
  if (digits.length !== 11) {
    return "[CPF_INVALIDO]";
  }

  return `${digits.slice(0, 3)}.***.***-${digits.slice(-2)}`;
}

// Interfaces removidas - não são mais necessárias após simplificação

// Funções de verificação removidas - não são mais necessárias
// pois geravam avisos falsos (erro 422 é esperado para consentimentos já revogados)

async function deleteAllUserData(
  userIdOrEmail: string,
  confirmDeletion: boolean = false
) {
  try {
    console.log("🔍 Fetching user...");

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
        userAccountAccesses: {
          include: {
            account: true,
          },
        },
        creditCardTransactions: true,
        creditCards: true,
      },
    });

    if (!user) {
      console.log("❌ User not found");
      return;
    }

    const userAccountIds = Array.from(
      new Set(user.userAccountAccesses.map(access => access.accountId))
    );
    const accountTransactionsCount = await prisma.transaction.count({
      where: {
        account: {
          userAccesses: {
            some: {
              userId: user.id,
            },
          },
        },
      },
    });

    console.log(
      `👤 User found: ${user.name || user.email} (CPF: ${maskCpf(user.cpf)})`
    );
    console.log("📊 User data stats:");
    console.log(`  - Consents: ${user.consents.length}`);
    console.log(`  - Account accesses: ${user.userAccountAccesses.length}`);
    console.log(`  - Credit cards: ${user.creditCards.length}`);
    console.log(`  - Account transactions: ${accountTransactionsCount}`);
    console.log(`  - Card transactions: ${user.creditCardTransactions.length}`);

    // Contar transações unificadas
    const unifiedTransactionsCount = await prisma.unifiedTransactions.count({
      where: { userId: user.id },
    });
    console.log(`  - Unified transactions: ${unifiedTransactionsCount}`);

    // Modo preview - apenas mostrar aviso de segurança
    if (!confirmDeletion) {
      console.log(
        "\n⚠️  WARNING: This operation will permanently delete ALL user data!"
      );
      console.log("   Including:");
      console.log("   - Local database data");
      console.log("   - Consents in the Open Finance API");
      console.log(
        "\n   The user will be deleted from Clerk — must sign up fresh to return."
      );
      console.log("   To confirm, run the script with --confirm=true");
      console.log(
        "   Exemplo: tsx scripts/delete-user-data.ts user@example.com --confirm=true"
      );
      return;
    }

    // Confirmação dupla - pedir confirmação final no terminal
    console.log("\n🚨 FINAL CONFIRMATION REQUIRED 🚨");
    console.log("=====================================");
    console.log("You are about to PERMANENTLY delete:");
    console.log(`- User: ${user.name || user.email}`);
    console.log(`- CPF: ${maskCpf(user.cpf)} (will be kept)`);
    console.log(`- ID: ${user.id}`);
    console.log(`- Clerk ID: ${user.clerkId}`);
    console.log("=====================================");
    console.log("Data that will be deleted:");
    console.log(`- ${user.consents.length} consents`);
    console.log(`- ${user.userAccountAccesses.length} account access links`);
    console.log(`- ${user.creditCards.length} credit cards`);
    console.log(`- ${accountTransactionsCount} account transactions`);
    console.log(`- ${user.creditCardTransactions.length} card transactions`);
    console.log(`- ${unifiedTransactionsCount} unified transactions`);
    console.log("=====================================");

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const answer = await new Promise<string>(resolve => {
      rl.question('\n🚨 Type "DELETE" to confirm deletion: ', resolve);
    });

    rl.close();

    if (answer !== "DELETE") {
      console.log("❌ Operation cancelled. No data was deleted.");
      return;
    }

    console.log("\n🔄 Starting deletion process...");

    // 1. Revogar todos os consentimentos ativos na API Open Finance
    console.log("🔐 Revoking consents in the Open Finance API...");
    for (const consent of user.consents) {
      if (consent.status === "AUTHORISED") {
        try {
          await revokeConsent(consent.consentId);
          console.log(`  ✅ Consent ${consent.consentId} revoked in the API`);
        } catch (error: unknown) {
          console.log(
            `  ⚠️  Error revoking consent ${consent.consentId}:`,
            error instanceof Error ? error.message : String(error)
          );
        }
      }
    }

    // 1.1 Limpar cache de tokens específicos após revogação
    console.log("🧹 Clearing specific token cache for each consent...");

    // Limpar cache dos tokens específicos para cada consentimento revogado
    for (const consent of user.consents) {
      if (consent.status === "AUTHORISED") {
        try {
          openFinanceTokenManager.cleanup(consent.consentId);
          console.log(`  ✅ Specific token cache ${consent.consentId} cleared`);
        } catch (error: unknown) {
          console.log(
            `  ⚠️  Error clearing token cache ${consent.consentId}:`,
            error instanceof Error ? error.message : String(error)
          );
        }
      }
    }

    // 2. Deletar dados em ordem correta (respeitando foreign keys)
    console.log("🗑️ Deleting database data...");

    // 2.1 Deletar transações unificadas
    console.log("  📊 Deleting unified transactions...");
    const deletedUnifiedTransactions =
      await prisma.unifiedTransactions.deleteMany({
        where: { userId: user.id },
      });
    console.log(
      `    ✅ ${deletedUnifiedTransactions.count} unified transactions deleted`
    );

    // 2.2 Deletar transações de cartão de crédito
    console.log("  💳 Deleting credit card transactions...");
    const deletedCreditCardTransactions =
      await prisma.creditCardTransaction.deleteMany({
        where: { userId: user.id },
      });
    console.log(
      `    ✅ ${deletedCreditCardTransactions.count} card transactions deleted`
    );

    // 2.3 Deletar transações de conta
    console.log("  🏦 Deleting account transactions...");
    console.log(
      "    ⏭️  Skipped: account transactions are global/shared; they are deleted only for orphan accounts later"
    );

    // 2.4 Deletar faturas e dados relacionados de cartão
    console.log("  📄 Deleting card bills...");
    for (const creditCard of user.creditCards) {
      // Deletar finance charges
      await prisma.creditCardBillFinanceCharge.deleteMany({
        where: {
          creditCardBill: {
            creditCardAccountId: creditCard.creditCardAccountId,
          },
        },
      });

      // Deletar payments
      await prisma.creditCardBillPayment.deleteMany({
        where: {
          creditCardBill: {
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
    console.log("  💳 Deleting credit cards...");
    const deletedCreditCards = await prisma.creditCard.deleteMany({
      where: { userId: user.id },
    });
    console.log(`    ✅ ${deletedCreditCards.count} credit cards deleted`);

    // 2.6 Deletar acessos do usuário às contas
    console.log("  🔗 Deleting user account access links...");
    const deletedUserAccountAccesses =
      await prisma.userAccountAccess.deleteMany({
        where: { userId: user.id },
      });
    console.log(
      `    ✅ ${deletedUserAccountAccesses.count} account access links deleted`
    );

    // 2.7 Deletar contas órfãs (sem nenhum usuário vinculado)
    console.log("  🏦 Deleting orphan global accounts...");
    const orphanAccountIds = (
      await prisma.account.findMany({
        where: {
          accountId: { in: userAccountIds },
          userAccesses: { none: {} },
        },
        select: { accountId: true },
      })
    ).map(account => account.accountId);

    if (orphanAccountIds.length > 0) {
      await prisma.transaction.deleteMany({
        where: { accountId: { in: orphanAccountIds } },
      });
    }

    const deletedAccounts = await prisma.account.deleteMany({
      where: { accountId: { in: orphanAccountIds } },
    });
    console.log(`    ✅ ${deletedAccounts.count} orphan accounts deleted`);

    // 2.8 Deletar resources
    console.log("  📋 Deleting resources...");
    for (const consent of user.consents) {
      await prisma.resource.deleteMany({
        where: { consentId: consent.consentId },
      });
    }

    // 2.9 Deletar consentimentos
    console.log("  🔐 Deleting consents...");
    const deletedConsents = await prisma.consent.deleteMany({
      where: { userId: user.id },
    });
    console.log(`    ✅ ${deletedConsents.count} consents deleted`);

    // 3. Deletar o registro User ANTES do Clerk — age como lock de concorrência.
    //    O webhook user.deleted que o Clerk dispara chama deleteUserData(), que faz
    //    prisma.user.findUnique primeiro e retorna early se o User já não existe.
    //    Assim o webhook nunca processa dados que o script já deletou.
    console.log("🗑️ Deleting local User record (concurrency lock)...");
    await prisma.user.delete({ where: { id: user.id } });
    console.log(`  ✅ User record ${user.id} deleted from database`);

    // 4. Deletar usuário no Clerk — dispara webhook user.deleted, que retorna early
    //    porque o User já foi removido no passo anterior.
    //    Se este passo falhar: dados locais já foram apagados, mas o Clerk user persiste.
    //    Remediação: deletar manualmente no Clerk Dashboard usando clerkId abaixo.
    console.log("🔐 Deleting user from Clerk...");
    try {
      const clerk = getClerkClient();
      await clerk.users.deleteUser(user.clerkId);
      console.log(`  ✅ User ${user.clerkId} deleted from Clerk`);
    } catch (error: unknown) {
      const isAlreadyDeleted =
        isClerkAPIResponseError(error) && error.status === 404;
      if (isAlreadyDeleted) {
        console.log(
          `  ℹ️  User ${user.clerkId} not found in Clerk (already deleted)`
        );
      } else {
        const msg = isClerkAPIResponseError(error)
          ? `status=${error.status} errors=${JSON.stringify(error.errors)}`
          : String(error);
        console.error(`  ❌ Error deleting from Clerk: ${msg}`);
        console.error(
          `  ⚠️  Remediation: delete manually in Clerk Dashboard — clerkId=${user.clerkId}`
        );
        throw error;
      }
    }

    console.log("\n✅ Deletion process completed!");
    console.log("📋 Deletion summary:");
    console.log(`  - User: ${user.name || user.email}`);
    console.log(`  - Consents revoked: ${user.consents.length}`);
    console.log("  - Specific token cache cleared: ✅");
    console.log("  - Local database data deleted: ✅");
    console.log("  - User record deleted from database: ✅");
    console.log(
      "  - User deleted from Clerk: ✅ (must sign up again to return)"
    );
    console.log("\n🎉 Deletion complete! User must sign up fresh to return.");
  } catch (error) {
    console.error("❌ Error during deletion:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Função para listar usuários (útil para debug)
async function listUsers() {
  try {
    console.log("📋 Listing users...");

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

    console.log("\n👥 Last 10 users:");
    users.forEach((user, index) => {
      console.log(`  ${index + 1}. ${user.name || "No name"} (${user.email})`);
      console.log(`     ID: ${user.id}`);
      console.log(`     CPF: ${user.cpf}`);
      console.log(`     Clerk ID: ${user.clerkId}`);
      console.log(
        `     Created at: ${user.createdAt.toLocaleDateString("en-US")}`
      );
      console.log("");
    });

    console.log("💡 To delete a user's data, use:");
    console.log(
      "   npm run db:delete-user-data <email|id|clerkId> -- --confirm=true"
    );
    console.log("   ou");
    console.log(
      "   tsx scripts/delete-user-data.ts <email|id|clerkId> --confirm=true"
    );
  } catch (error) {
    console.error("❌ Error listing users:", error);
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
      console.log("🎉 Script finished!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Fatal error:", error);
      process.exit(1);
    });
}

export { deleteAllUserData, listUsers };
