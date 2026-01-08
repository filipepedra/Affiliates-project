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
    console.error(
      "❌ Usage: npm run clear:tokens <consent-id> [--dry-run] [--yes]"
    );
    console.error(
      "Example: npm run clear:tokens CQl3Wp6iHUk_A0U5CVWKbJwrdvcYPUX_kKIhf8F9Czc"
    );
    process.exit(1);
  }

  await requireConfirmation(`Confirm token cleanup for consent ${consentId}?`, {
    assumeYes,
  });

  if (dryRun) {
    console.log("[dry-run] The script ran in simulation mode.");
    console.log(`  ℹ️  Tokens for consent ${consentId} would be cleared.`);
    return;
  }

  console.log(`\n🔄 Clearing tokens for consent: ${consentId}\n`);

  try {
    const manager = openFinanceTokenManager.getInstance(consentId);

    // Force a token refresh by invalidating current token
    console.log("🗑️ Invalidating current token...");

    // This will force a fresh token on next use
    await manager.forceRefresh();

    console.log("✅ Tokens cleared successfully!");
    console.log(`📝 Audit: tokens cleared for consent ${consentId}`);
    console.log("\n💡 Next sync will generate new tokens.\n");
  } catch (error) {
    console.error("❌ Error clearing tokens:");
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main();
