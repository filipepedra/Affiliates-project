import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";
import { openFinanceTokenManager } from "@/open-finance/openFinanceTokenManager";
import { ConsentStatus } from "@prisma/client";
import { syncConsents } from "../sync-consents/sync-user-consents";

interface ConsentHealthResult {
  consentId: string;
  organizationName: string;
  status: "HEALTHY" | "UNHEALTHY" | "ALREADY_REJECTED";
  error?: string;
  revoked?: boolean;
  revokeError?: string;
}

async function validateConsentHealth(
  consentId: string,
  organizationName: string
): Promise<ConsentHealthResult> {
  try {
    console.log(
      `  🔄 Testing token refresh for consent: ${organizationName} (${consentId})`
    );

    // Try to refresh the token
    const tokenManager = openFinanceTokenManager.getInstance(consentId);
    await tokenManager.forceRefresh();

    console.log(`    ✅ Token refresh successful - HEALTHY`);
    return {
      consentId,
      organizationName,
      status: "HEALTHY",
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.log(`    ❌ Token refresh failed - UNHEALTHY`);
    console.log(`       Error: ${errorMessage}`);

    return {
      consentId,
      organizationName,
      status: "UNHEALTHY",
      error: errorMessage,
    };
  }
}

async function revokeUnhealthyConsent(
  consentId: string,
  userId: string,
  organizationName: string
): Promise<ConsentHealthResult> {
  try {
    console.log(
      `  🔄 Attempting to revoke consent: ${organizationName} (${consentId})`
    );

    // Revoke via Open Finance API
    await revokeConsent(consentId);
    console.log(`    📡 Revoke request sent to Open Finance`);

    // Update local database status
    await prisma.consent.update({
      where: { consentId, userId },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
    console.log(`    ✅ Status updated to REJECTED in database`);

    return {
      consentId,
      organizationName,
      status: "UNHEALTHY",
      revoked: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.log(`    ❌ Revocation failed`);
    console.log(`       Error: ${errorMessage}`);

    return {
      consentId,
      organizationName,
      status: "UNHEALTHY",
      error: errorMessage,
      revokeError: errorMessage,
    };
  }
}

async function main() {
  const email = process.argv[2];

  if (!email) {
    console.error("❌ Usage: npm run consents:revoke-unhealthy <email>");
    console.error(
      "Example: npm run consents:revoke-unhealthy user@example.com"
    );
    process.exit(1);
  }

  console.log(
    "\n╔════════════════════════════════════════════════════════════════╗"
  );
  console.log(
    "║           CONSENT HEALTH CHECK SCRIPT                          ║"
  );
  console.log(
    "╚════════════════════════════════════════════════════════════════╝\n"
  );

  try {
    // Find user by email
    console.log(`🔍 Looking for user with email: ${email}`);
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      console.error(`❌ User not found with email: ${email}`);
      process.exit(1);
    }

    console.log(`✅ Found user: ${user.name} (${user.email})`);

    const cpf = user.cpf?.replace(/\D/g, "") || "";
    const cpfsToSync = cpf ? [cpf] : [];
    if (cpfsToSync.length === 0) {
      console.log("⚠️  No CPF registered; skipping consent sync.\n");
    } else {
      console.log("\n🔁 Syncing consents before health check...\n");
      for (const cpfToSync of cpfsToSync) {
        try {
          console.log(`  📡 Syncing consents for CPF: ${cpfToSync}`);
          const response = await syncConsents(cpfToSync, user.id);
          console.log(
            `    ✅ Synced ${response.updatedCount} consent(s) for ${cpfToSync}`
          );
          if (response.failedToUpdateCount > 0) {
            console.log(
              `    ⚠️  Failed to update: ${response.failedToUpdateCount}`
            );
          }
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : String(error);
          console.log(`    ❌ Sync failed: ${errorMessage}`);
        }
      }
      console.log("");
    }

    const consentsToCheck = await prisma.consent.findMany({
      where: {
        userId: user.id,
        status: ConsentStatus.AUTHORISED,
      },
    });

    console.log(`   Total consents to check: ${consentsToCheck.length}\n`);

    if (consentsToCheck.length === 0) {
      console.log("ℹ️  No active consents found for this user.\n");
      process.exit(0);
    }

    // Validate each consent
    console.log("🔬 Starting consent validation...\n");
    const results: ConsentHealthResult[] = [];

    for (const consent of consentsToCheck) {
      const result = await validateConsentHealth(
        consent.consentId,
        consent.organizationName || "Unknown Bank"
      );
      results.push(result);
    }

    // Process unhealthy consents
    console.log("\n📋 Processing unhealthy consents...\n");
    const unhealthyConsents = results.filter(
      r => r.status === "UNHEALTHY" && !r.revoked
    );

    for (const unhealthy of unhealthyConsents) {
      const revokeResult = await revokeUnhealthyConsent(
        unhealthy.consentId,
        user.id,
        unhealthy.organizationName
      );
      // Update the result with revoke status
      const index = results.findIndex(r => r.consentId === unhealthy.consentId);
      if (index >= 0) {
        results[index] = revokeResult;
      }
    }

    // Generate summary
    console.log(
      "\n╔════════════════════════════════════════════════════════════════╗"
    );
    console.log(
      "║                       SUMMARY REPORT                          ║"
    );
    console.log(
      "╚════════════════════════════════════════════════════════════════╝\n"
    );

    const healthy = results.filter(r => r.status === "HEALTHY").length;
    const unhealthy = results.filter(r => r.status === "UNHEALTHY").length;
    const revoked = results.filter(r => r.revoked).length;
    const revokedFailed = results.filter(
      r => r.status === "UNHEALTHY" && r.revokeError
    ).length;

    console.log(`Total Consents Checked:     ${results.length}`);
    console.log(`  ✅ Healthy:               ${healthy}`);
    console.log(`  ❌ Unhealthy:             ${unhealthy}`);
    console.log(`  🗑️  Successfully Revoked:  ${revoked}`);
    console.log(`  ⚠️  Revocation Failed:      ${revokedFailed}\n`);

    if (unhealthy > 0) {
      console.log("Unhealthy Consents:");
      results
        .filter(r => r.status === "UNHEALTHY")
        .forEach(result => {
          const revokeStatus = result.revoked
            ? "✅ Revoked"
            : result.revokeError
              ? `❌ Revoke failed: ${result.revokeError}`
              : "⚠️  Not revoked";
          console.log(`  • ${result.organizationName}`);
          console.log(`    Error: ${result.error}`);
          console.log(`    Revoke: ${revokeStatus}`);
        });
      console.log("");
    }

    console.log("✨ Health check completed successfully!\n");
  } catch (error) {
    console.error("\n❌ An error occurred during health check:");
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
