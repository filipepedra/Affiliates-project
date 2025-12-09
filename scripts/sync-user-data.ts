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

function parseArgs() {
  const args = process.argv.slice(2);
  const userArg = args[0];
  return { userArg };
}

async function main() {
  const { userArg } = parseArgs();

  if (!userArg) {
    console.error("Usage: npm run sync:user <user-id-or-email>");
    process.exit(1);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ id: userArg }, { email: userArg }],
    },
  });

  if (!user) {
    console.error("User not found");
    process.exit(1);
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

main().catch(err => {
  console.error("❌ Sync failed:", err);
  process.exit(1);
});
