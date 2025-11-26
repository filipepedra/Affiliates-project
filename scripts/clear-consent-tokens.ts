#!/usr/bin/env tsx
/**
 * Script to clear cached Open Finance tokens for a specific consent
 *
 * Usage:
 *   npm run clear:tokens <consent-id>
 */

import "./load-env";
import { openFinanceTokenManager } from "@/open-finance/openFinanceTokenManager";
import { requireConfirmation } from "./utils/confirm-action";

async function main() {
  const consentId = process.argv[2];
  const dryRun = process.argv.includes("--dry-run");
  const assumeYes = process.argv.includes("--yes");

  if (!consentId) {
    console.error("❌ Usage: npm run clear:tokens <consent-id> [--dry-run] [--yes]");
    console.error("Example: npm run clear:tokens CQl3Wp6iHUk_A0U5CVWKbJwrdvcYPUX_kKIhf8F9Czc");
    process.exit(1);
  }

  await requireConfirmation(
    `Confirm token cleanup for consent ${consentId}?`,
    { assumeYes }
  );

  if (dryRun) {
    console.log("[dry-run] O script foi executado em modo de simulação.");
    console.log(`  ℹ️  Tokens para o consent ${consentId} seriam limpos.`);
    return;
  }

  console.log(`\n🔄 Limpando tokens para consent: ${consentId}\n`);

  try {
    const manager = openFinanceTokenManager.getInstance(consentId);

    // Force a token refresh by invalidating current token
    console.log("🗑️ Invalidando token atual...");

    // This will force a fresh token on next use
    await manager.forceRefresh();

    console.log("✅ Tokens limpos com sucesso!");
    console.log(`📝 Audit: tokens cleared for consent ${consentId}`);
    console.log("\n💡 Próxima sincronização irá gerar novos tokens.\n");
  } catch (error) {
    console.error("❌ Erro ao limpar tokens:");
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main();
