import { prisma } from "@/lib/prisma";
import { getConsentDetails } from "@/open-finance/api";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";
import axios from "axios";

dotenv.config();

type BackfillStats = {
  processed: number;
  updated: number;
  missingExpiration: number;
  failed: number;
};

const DEFAULT_CONCURRENCY = 1;
const MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 500;

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryableError(error: unknown) {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    return status === 408 || status === 429 || status === 500 || status === 503;
  }
  return false;
}

function getErrorContext(error: unknown) {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401 || status === 403) {
      return {
        category: "auth",
        status,
        message: error.message,
      };
    }
    if (status === 404) {
      return {
        category: "not_found",
        status,
        message: error.message,
      };
    }
    if (status === 429) {
      return {
        category: "rate_limited",
        status,
        message: error.message,
      };
    }
    if (status && status >= 500) {
      return {
        category: "upstream",
        status,
        message: error.message,
      };
    }
    if (!status) {
      return {
        category: "network",
        status: null,
        message: error.message,
      };
    }
    return {
      category: "http",
      status,
      message: error.message,
    };
  }

  if (error instanceof Error) {
    return {
      category: "unknown",
      status: null,
      message: error.message,
    };
  }

  return {
    category: "unknown",
    status: null,
    message: String(error),
  };
}

async function getConsentDetailsWithRetry(consentId: string) {
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= MAX_RETRIES) {
    try {
      return await getConsentDetails(consentId);
    } catch (error) {
      lastError = error;
      if (attempt === MAX_RETRIES || !isRetryableError(error)) {
        throw error;
      }

      const delay = BASE_RETRY_DELAY_MS * 2 ** attempt;
      await sleep(delay);
      attempt += 1;
    }
  }

  throw lastError;
}

async function processConsent(consentId: string) {
  const details = await getConsentDetailsWithRetry(consentId);

  if (!details.expirationDateTime) {
    return { status: "missing_expiration" as const };
  }

  await prisma.consent.update({
    where: { consentId },
    data: { expirationDateTime: new Date(details.expirationDateTime) },
  });

  return { status: "updated" as const };
}

async function backfillConsentExpirationDateTime(
  limit?: number,
  concurrency: number = DEFAULT_CONCURRENCY
) {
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

  console.log(
    `Found ${consents.length} consent(s) with NULL expirationDateTime.`
  );

  const safeConcurrency = Math.max(1, Math.floor(concurrency));
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < consents.length) {
      const index = nextIndex;
      nextIndex += 1;

      const consent = consents[index];
      const progress = index + 1;
      stats.processed += 1;

      try {
        const result = await processConsent(consent.consentId);
        if (result.status === "missing_expiration") {
          stats.missingExpiration += 1;
          console.log(
            `[${progress}/${consents.length}] ${consent.consentId}: no expirationDateTime from API`
          );
          continue;
        }

        stats.updated += 1;
        console.log(
          `[${progress}/${consents.length}] ${consent.consentId}: updated`
        );
      } catch (error) {
        stats.failed += 1;
        const errorContext = getErrorContext(error);
        console.error(
          `[${progress}/${consents.length}] ${consent.consentId}: failed (${errorContext.category}${
            errorContext.status ? `:${errorContext.status}` : ""
          }) - ${errorContext.message}`,
          error
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(safeConcurrency, consents.length) }, () =>
      worker()
    )
  );

  return stats;
}

async function main() {
  const rawLimit = process.argv[2];
  const rawConcurrency = process.argv[3];
  let limit: number | undefined;
  let concurrency = DEFAULT_CONCURRENCY;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      console.error(
        "Usage: npm run consents:backfill-expiration [limit] [concurrency]"
      );
      process.exit(1);
    }
    limit = parsedLimit;
  }
  if (rawConcurrency) {
    const parsedConcurrency = Number(rawConcurrency);
    if (!Number.isFinite(parsedConcurrency) || parsedConcurrency <= 0) {
      console.error(
        "Usage: npm run consents:backfill-expiration [limit] [concurrency]"
      );
      process.exit(1);
    }
    concurrency = parsedConcurrency;
  }

  console.log("Starting consent expirationDateTime backfill...\n");
  console.log(`Concurrency: ${concurrency}`);

  try {
    const stats = await backfillConsentExpirationDateTime(limit, concurrency);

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
