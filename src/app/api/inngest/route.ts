import { serve } from "inngest/next";
import type { NextRequest } from "next/server";
import { inngest } from "@/inngest/client";
import {
  buildUserFinancialSnapshot,
  categorizeUncategorizedTransactionsFanout,
  categorizeUncategorizedTransactions,
  dailySnapshotRebuild,
  dailyOpenFinanceSync,
  posthogErrorTrackingTest,
  syncUser,
  weeklyDigestScheduler,
  whatsappWeeklyAnalysisInteraction,
} from "@/inngest/functions";
import { evaluateDailySnapshotRebuildGate } from "./daily-snapshot-gate";
import { evaluateDailyOpenFinanceSyncGate } from "./daily-sync-gate";
import { evaluateWeeklyDigestSchedulerGate } from "./weekly-digest-scheduler-gate";

// Fluid Compute allows longer execution time for Inngest handlers
export const maxDuration = 800;

const dailySyncGate = evaluateDailyOpenFinanceSyncGate({
  vercelEnv: process.env.VERCEL_ENV,
  forceEnableDailySync: process.env.INNGEST_ENABLE_DAILY_SYNC,
});
const dailySnapshotGate = evaluateDailySnapshotRebuildGate({
  vercelEnv: process.env.VERCEL_ENV,
  forceEnableDailySnapshot: process.env.INNGEST_ENABLE_DAILY_SNAPSHOT,
});
const weeklyDigestSchedulerGate = evaluateWeeklyDigestSchedulerGate({
  disableWeeklyDigest: process.env.INNGEST_DISABLE_WEEKLY_DIGEST,
});
const isPostHogVerificationEnabled =
  process.env.VERCEL_ENV !== "production" &&
  process.env.POSTHOG_VERIFICATION_ENABLED === "true";

if (!dailySyncGate.enabled) {
  console.warn(
    "[inngest] daily-open-finance-sync schedule not registered for this deployment",
    {
      vercelEnv: process.env.VERCEL_ENV ?? "undefined",
      nodeEnv: process.env.NODE_ENV ?? "undefined",
      forcedDailySync: process.env.INNGEST_ENABLE_DAILY_SYNC ?? "undefined",
      reason: dailySyncGate.reason,
    }
  );
}

if (!dailySnapshotGate.enabled) {
  console.warn(
    "[inngest] daily-snapshot-rebuild schedule not registered for this deployment",
    {
      vercelEnv: process.env.VERCEL_ENV ?? "undefined",
      nodeEnv: process.env.NODE_ENV ?? "undefined",
      forcedDailySnapshot:
        process.env.INNGEST_ENABLE_DAILY_SNAPSHOT ?? "undefined",
      reason: dailySnapshotGate.reason,
    }
  );
}

if (!weeklyDigestSchedulerGate.enabled) {
  console.warn("[inngest] weekly-digest-scheduler not registered", {
    vercelEnv: process.env.VERCEL_ENV ?? "undefined",
    nodeEnv: process.env.NODE_ENV ?? "undefined",
    disableWeeklyDigest:
      process.env.INNGEST_DISABLE_WEEKLY_DIGEST ?? "undefined",
    reason: weeklyDigestSchedulerGate.reason,
  });
}

const handlers = serve({
  client: inngest,
  functions: [
    categorizeUncategorizedTransactionsFanout,
    categorizeUncategorizedTransactions,
    buildUserFinancialSnapshot,
    syncUser,
    ...(isPostHogVerificationEnabled ? [posthogErrorTrackingTest] : []),
    whatsappWeeklyAnalysisInteraction,
    ...(weeklyDigestSchedulerGate.enabled ? [weeklyDigestScheduler] : []),
    ...(dailySyncGate.enabled ? [dailyOpenFinanceSync] : []),
    ...(dailySnapshotGate.enabled ? [dailySnapshotRebuild] : []),
  ],
});

type PutHandler = NonNullable<typeof handlers.PUT>;
type PutHandlerCtx = Parameters<PutHandler>[1];

export const GET = handlers.GET;
export const POST = handlers.POST;

// Inngest CLI issues a PUT for signing/health; guard empty bodies to avoid JSON parse errors.
export const PUT = async (req: NextRequest, ctx: PutHandlerCtx) => {
  try {
    const contentLength = req.headers.get("content-length");
    const hasBody = contentLength !== null && contentLength !== "0";
    const bodyText = hasBody ? await req.clone().text() : "";

    if (!bodyText) {
      return new Response("ok", { status: 200 });
    }

    return await handlers.PUT?.(req, ctx);
  } catch {
    return new Response("ok", { status: 200 });
  }
};
