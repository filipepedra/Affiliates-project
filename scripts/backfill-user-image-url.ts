import "./load-env";

import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

type ScriptOptions = {
  dryRun: boolean;
  limit: number;
  batch: number;
  concurrency: number;
  refreshMissingOnly: boolean;
};

type ScriptCounts = {
  scanned: number;
  updated: number;
  failed: number;
};

const DEFAULT_OPTIONS: ScriptOptions = {
  dryRun: true,
  limit: 0,
  batch: 50,
  concurrency: 5,
  refreshMissingOnly: true,
};

function parseNumberFlag(args: string[], name: string, fallback: number) {
  const flag = args.find(arg => arg.startsWith(`--${name}=`));
  if (!flag) return fallback;
  const value = Number(flag.split("=")[1]);
  return Number.isFinite(value) ? value : fallback;
}

function parseBooleanFlag(args: string[], name: string, fallback: boolean) {
  const explicit = args.find(arg => arg.startsWith(`--${name}=`));
  if (explicit) {
    const value = explicit.split("=")[1];
    return !["false", "0", "no"].includes(value.toLowerCase());
  }
  if (args.includes(`--no-${name}`)) {
    return false;
  }
  if (args.includes(`--${name}`)) {
    return true;
  }
  return fallback;
}

function buildOptions(args: string[]): ScriptOptions {
  return {
    dryRun: parseBooleanFlag(args, "dry-run", DEFAULT_OPTIONS.dryRun),
    limit: parseNumberFlag(args, "limit", DEFAULT_OPTIONS.limit),
    batch: parseNumberFlag(args, "batch", DEFAULT_OPTIONS.batch),
    concurrency: parseNumberFlag(
      args,
      "concurrency",
      DEFAULT_OPTIONS.concurrency
    ),
    refreshMissingOnly: parseBooleanFlag(
      args,
      "refresh-missing-only",
      DEFAULT_OPTIONS.refreshMissingOnly
    ),
  };
}

function isHttpsImageUrl(imageUrl: string | null | undefined) {
  return Boolean(imageUrl && imageUrl.startsWith("https://"));
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  handler: (item: T) => Promise<void>
) {
  let index = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const workers = Array.from({ length: workerCount }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await handler(current);
    }
  });

  await Promise.all(workers);
}

async function main() {
  const options = buildOptions(process.argv.slice(2));
  const counts: ScriptCounts = { scanned: 0, updated: 0, failed: 0 };

  console.log("Starting Clerk imageUrl backfill...", {
    dryRun: options.dryRun,
    limit: options.limit || "all",
    batch: options.batch,
    concurrency: options.concurrency,
    refreshMissingOnly: options.refreshMissingOnly,
  });

  let cursor: string | undefined;
  let hasMore = true;

  while (hasMore) {
    const remaining = options.limit > 0 ? options.limit - counts.scanned : null;
    if (remaining !== null && remaining <= 0) {
      break;
    }

    const take =
      remaining !== null ? Math.min(options.batch, remaining) : options.batch;
    const whereClause = options.refreshMissingOnly
      ? { imageUrl: null }
      : undefined;

    const users = await prisma.user.findMany({
      where: whereClause,
      take,
      orderBy: { id: "asc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        clerkId: true,
        imageUrl: true,
      },
    });

    if (users.length === 0) {
      hasMore = false;
      break;
    }

    await runWithConcurrency(users, options.concurrency, async user => {
      counts.scanned += 1;

      try {
        const clerkUser = await clerkClient.users.getUser(user.clerkId);
        const imageUrl = isHttpsImageUrl(clerkUser.imageUrl)
          ? clerkUser.imageUrl
          : null;

        if (!options.dryRun) {
          await prisma.user.update({
            where: { id: user.id },
            data: {
              imageUrl,
              imageUrlSyncedAt: new Date(),
            },
          });
        }

        counts.updated += 1;
      } catch (error) {
        counts.failed += 1;
        console.error("Failed to sync user imageUrl", {
          userId: user.id,
          error,
        });
      }
    });

    cursor = users[users.length - 1]?.id;
  }

  console.log("Backfill finished.", counts);
}

main()
  .catch(error => {
    console.error("Backfill failed.", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
