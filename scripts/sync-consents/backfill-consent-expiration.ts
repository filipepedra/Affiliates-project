import { prisma } from "@/lib/prisma";
import { getConsentDetails } from "@/open-finance/api";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";

dotenv.config();

type BackfillStats = {
  processed: number;
  updated: number;
  missingExpiration: number;
  failed: number;
};

async function backfillConsentExpirationDateTime(limit?: number) {
  const consents = await prisma.consent.findMany({
    where: { expirationDateTime: null },
    select: { consentId: true },
    take: limit,
    orderBy: { createdAt: "asc" },
  });

  const stats: BackfillStats = {
    processed: 0,
    updated: 0,
    missingExpiration: 0,
    failed: 0,
  };

  console.log(`Found ${consents.length} consent(s) with NULL expirationDateTime.`);

  for (const consent of consents) {
    stats.processed += 1;

    try {
      const details = await getConsentDetails(consent.consentId);

      if (!details.expirationDateTime) {
        stats.missingExpiration += 1;
        console.log(
          `[${stats.processed}/${consents.length}] ${consent.consentId}: no expirationDateTime from API`
        );
        continue;
      }

      await prisma.consent.update({
        where: { consentId: consent.consentId },
        data: { expirationDateTime: new Date(details.expirationDateTime) },
      });

      stats.updated += 1;
      console.log(
        `[${stats.processed}/${consents.length}] ${consent.consentId}: updated`
      );
    } catch (error) {
      stats.failed += 1;
      console.error(
        `[${stats.processed}/${consents.length}] ${consent.consentId}: failed`,
        error
      );
    }
  }

  return stats;
}

async function main() {
  const rawLimit = process.argv[2];
  let limit: number | undefined;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      console.error("Usage: npm run consents:backfill-expiration [limit]");
      process.exit(1);
    }
    limit = parsedLimit;
  }

  console.log("Starting consent expirationDateTime backfill...\n");

  try {
    const stats = await backfillConsentExpirationDateTime(limit);

    console.log("\nBackfill finished.");
    console.log(`Processed: ${stats.processed}`);
    console.log(`Updated: ${stats.updated}`);
    console.log(`Without expirationDateTime: ${stats.missingExpiration}`);
    console.log(`Failed: ${stats.failed}`);
  } catch (error) {
    console.error("Backfill failed:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}

export { backfillConsentExpirationDateTime };
