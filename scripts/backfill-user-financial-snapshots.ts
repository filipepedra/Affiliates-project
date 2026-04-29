import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { enqueueFinancialSnapshotRebuildNonFatal } from "../src/lib/financial-snapshot/build-snapshot-triggers";

function readBatchSize() {
  const arg = process.argv.find(value => value.startsWith("--batch-size="));
  const parsed = arg ? Number(arg.split("=")[1]) : 100;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 100;
}

async function main() {
  const batchSize = readBatchSize();
  let cursor: string | undefined;
  let totalSelected = 0;
  let totalEnqueued = 0;
  let hasMore = true;

  console.info("financial_snapshot_backfill_started", { batchSize });

  while (hasMore) {
    const users = await prisma.user.findMany({
      where: {
        consents: {
          some: { status: "AUTHORISED" },
        },
      },
      select: { id: true },
      orderBy: { id: "asc" },
      take: batchSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    if (users.length === 0) {
      hasMore = false;
      continue;
    }
    totalSelected += users.length;

    for (const user of users) {
      const ok = await enqueueFinancialSnapshotRebuildNonFatal(
        {
          userId: user.id,
          reason: "manual_backfill",
        },
        { stage: "manual-backfill" }
      );
      if (ok) totalEnqueued += 1;
    }

    cursor = users[users.length - 1].id;
    console.info("financial_snapshot_backfill_batch_enqueued", {
      totalSelected,
      totalEnqueued,
      cursor,
    });
  }

  console.info("financial_snapshot_backfill_completed", {
    totalSelected,
    totalEnqueued,
  });
}

main()
  .catch(error => {
    console.error("financial_snapshot_backfill_failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
