import { prisma } from "@/lib/prisma";
import { logOpenFinanceError } from "@/open-finance/helper";
import { syncConsentsForUser } from "@/open-finance/sync-steps";
import * as dotenv from "dotenv";
import { fileURLToPath } from "url";

dotenv.config();

// Sync consents - backend logic without HTTP/auth
interface SyncConsentsResponse {
  message: string;
  updatedCount: number;
  failedToUpdateCount: number;
}

export async function syncConsents(
  cpf: string,
  userId: string
): Promise<SyncConsentsResponse> {
  try {
    const response = await syncConsentsForUser(cpf, userId);
    return {
      message: "Consents synced successfully",
      updatedCount: response.synced,
      failedToUpdateCount: response.failed,
    };
  } catch (error) {
    logOpenFinanceError("Error fetching consents from API", error);
    throw new Error("Error fetching consents from Open Finance API");
  }
}

async function main() {
  const email = process.argv[2];

  if (!email) {
    console.error("❌ Usage: npm run sync:consents <email>");
    console.error("Example: npm run sync:consents user@example.com");
    process.exit(1);
  }

  console.log(
    "\n╔════════════════════════════════════════════════════════════════╗"
  );
  console.log(
    "║           USER CONSENT SYNCHRONIZATION SCRIPT                  ║"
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

    // Get user CPF (convert from single CPF string to array format)
    const cpf = user.cpf?.replace(/\D/g, ""); // Remove any formatting
    if (!cpf) {
      console.log("⚠️  Warning: User has no CPF registered");
      process.exit(0);
    }

    const cpfs = [cpf]; // Convert to array format expected by syncConsents

    console.log(`\n📱 CPFs to sync: ${cpfs.length}`);
    cpfs.forEach((cpf, i) => {
      console.log(`  ${i + 1}. ${cpf}`);
    });

    // Sync consents for each CPF
    console.log("\n🔄 Starting consent synchronization...\n");
    const results: Array<{
      cpf: string;
      status: "success" | "error";
      message?: string;
      consentCount?: number;
    }> = [];

    for (const cpf of cpfs) {
      try {
        console.log(`  📡 Syncing consents for CPF: ${cpf}`);
        const response = await syncConsents(cpf, user.id);

        console.log(
          `    ✅ Successfully synced ${response.updatedCount} consent(s)`
        );
        if (response.failedToUpdateCount > 0) {
          console.log(
            `    ⚠️  Failed to update: ${response.failedToUpdateCount}`
          );
        }

        results.push({
          cpf,
          status: "success",
          consentCount: response.updatedCount,
        });
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        console.log(`    ❌ Error: ${errorMessage}`);

        results.push({
          cpf,
          status: "error",
          message: errorMessage,
        });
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

    const successful = results.filter(r => r.status === "success").length;
    const failed = results.filter(r => r.status === "error").length;
    const totalConsents = results.reduce(
      (sum, r) => sum + (r.consentCount || 0),
      0
    );

    console.log(`👤 Users processed:     ${results.length}`);
    console.log(`  ✅ Successful:         ${successful}`);
    console.log(`  ❌ Failed:             ${failed}`);
    console.log(`  📊 Total consents:     ${totalConsents}\n`);

    if (totalConsents > 0) {
      console.log("📋 Breakdown by user:");
      results.forEach((result, index) => {
        const status = result.status === "success" ? "✅" : "❌";
        const consentCount = result.consentCount || 0;
        console.log(
          `  ${index + 1}. ${status} ${result.cpf}: ${consentCount} consent(s)`
        );
      });
      console.log("");
    }

    if (failed > 0) {
      console.log("Failed CPFs:");
      results
        .filter(r => r.status === "error")
        .forEach(result => {
          console.log(`  • ${result.cpf}`);
          console.log(`    Error: ${result.message}`);
        });
      console.log("");
    }

    console.log("✨ Consent synchronization completed!\n");
  } catch (error) {
    console.error("\n❌ An error occurred:");
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
