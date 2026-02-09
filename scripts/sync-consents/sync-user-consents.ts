import { prisma } from "@/lib/prisma";
import { getConsentList, Consent } from "@/open-finance/api";
import { serializeConsent } from "@/lib/serializers";
import { isAfter } from "date-fns";
import { logOpenFinanceError } from "@/open-finance/helper";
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
  // Fetch consents from Open Finance API
  let apiConsents: Consent[] = [];
  try {
    apiConsents = await getConsentList(cpf);
  } catch (error) {
    logOpenFinanceError("Error fetching consents from API", error);
    throw new Error("Error fetching consents from Open Finance API");
  }

  // Process each consent
  const results = await Promise.all(
    apiConsents
      // Due to a bug in the Open Finance API, filter out consents created before 2025-07-15
      .filter(consent => {
        if (!consent.statusUpdateDateTime) return false;
        return isAfter(
          new Date(consent.statusUpdateDateTime),
          new Date("2025-07-15")
        );
      })
      .map(async apiConsent => {
        try {
          const data = {
            status: apiConsent.status,
            statusUpdateDateTime: new Date(apiConsent.statusUpdateDateTime),
            permissions: apiConsent.permissions,
            creationDateTime: new Date(apiConsent.creationDateTime),
            expirationDateTime: apiConsent.expirationDateTime
              ? new Date(apiConsent.expirationDateTime)
              : null,
            loggedUserDocumentId: apiConsent.loggedUser.document.identification,
            loggedUserRel: apiConsent.loggedUser.document.rel,
            kind: apiConsent.kind,
            brandId: apiConsent.brandId,
            clientId: apiConsent.clientId,
            organizationName: apiConsent.organizationName,
            organizationLogo: apiConsent.organizationLogo,
            consentTerm: apiConsent.consentTerm,
            consentTermUnit: apiConsent.consentTermUnit,
          };

          const result = await prisma.consent.upsert({
            where: { consentId: apiConsent.id },
            create: {
              userId: userId,
              consentId: apiConsent.id,
              consentIdUrn: apiConsent.consentId,
              createdAt: new Date(apiConsent.creationDateTime),
              ...data,
            },
            update: data,
          });

          return serializeConsent(result);
        } catch (error) {
          console.error(`Error processing consent ${apiConsent.id}:`, error);
          return null;
        }
      })
  );

  const successfulResults = results.filter(result => result !== null);
  const failedResults = results.filter(result => result === null);

  return {
    message: "Consents synced successfully",
    updatedCount: successfulResults.length,
    failedToUpdateCount: failedResults.length,
  };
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
