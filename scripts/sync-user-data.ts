#!/usr/bin/env tsx
/**
 * Enqueue the Open Finance sync pipeline for a single user via Inngest.
 *
 * Usage:
 *   npm run sync:user <user-id-or-email>
 */

// Must load env first
import "./load-env";

import { prisma } from "@/lib/prisma";
import { SyncMode, SyncTrigger } from "@prisma/client";
import { enqueueSyncJob } from "@/open-finance/enqueue-sync-job";

type ExitFn = (code: number) => never;

function parseArgs(args: string[]) {
  const userArg = args[0];
  return { userArg };
}

export async function run(args = process.argv.slice(2), exitFn: ExitFn = process.exit) {
  const { userArg } = parseArgs(args);

  if (!userArg) {
    console.error("Usage: npm run sync:user <user-id-or-email>");
    exitFn(1);
    return;
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ id: userArg }, { email: userArg }],
    },
  });

  if (!user) {
    console.error("User not found");
    exitFn(1);
    return;
  }

  console.log(`👤 Syncing user ${user.name || user.email || user.id}`);

  const { jobId, enqueued, status } = await enqueueSyncJob({
    userId: user.id,
    mode: SyncMode.FULL,
    trigger: SyncTrigger.SCRIPT,
  });

  if (enqueued) {
    console.log(`🚀 Enqueued sync job ${jobId} for user ${user.id}`);
  } else {
    console.log(
      `ℹ️  Sync job ${jobId} already ${status.toLowerCase()} for user ${user.id}`
    );
  }
  console.log("ℹ️  Poll status via GET /api/open-finance/sync/:jobId if needed.");
}

if (require.main === module) {
  run().catch(err => {
    console.error("❌ Sync failed:", err);
    process.exit(1);
  });
}
