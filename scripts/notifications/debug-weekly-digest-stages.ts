#!/usr/bin/env tsx
import "../load-env";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  buildWeeklySnapshot,
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotPeriod,
} from "@/lib/notifications/weekly-snapshot";
import { generateWeeklyDigestCandidate } from "@/lib/notifications/candidates/weekly-digest-generator";
import { resolveUserPhone } from "@/lib/notifications/phone-resolver";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { evaluateWhatsAppWeeklyDigestPolicy } from "@/lib/notifications/policies";
import { prismaNotificationPolicyHistory } from "@/lib/notifications/adapters/prisma/notification-policy-history";

type Args = {
  email: string;
  weekRef: string;
};

function parseArgs(argv: string[]): Args {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    raw[token.slice(2)] = argv[i + 1];
    i += 1;
  }

  if (!raw.email || !raw["week-ref"]) {
    throw new Error(
      "Usage: tsx scripts/notifications/debug-weekly-digest-stages.ts --email <email> --week-ref <YYYY-MM-DD>"
    );
  }

  return {
    email: raw.email,
    weekRef: raw["week-ref"],
  };
}

function buildMask(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 6) return "***";
  return `${value.slice(0, 4)}***${value.slice(-2)}`;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));

  const user = await prisma.user.findFirst({
    where: {
      email: { equals: args.email, mode: Prisma.QueryMode.insensitive },
    },
    select: {
      id: true,
      email: true,
      clerkId: true,
      whatsappOptIn: true,
      phone: true,
      phoneSource: true,
    },
  });

  if (!user) {
    throw new Error(`User not found for email ${args.email}`);
  }

  const period: WeeklySnapshotPeriod = getWeeklyPeriodFromWeekRef(args.weekRef);
  const runtimePeriodKey = period.weekRef;

  const runInput = {
    userId: user.id,
    trigger: "manual" as const,
    dryRun: false,
    maxNotifications: 1,
    period,
    idempotency: {
      runId: "debug-run",
      idempotencyKey: `notif:${user.id}:weekly_digest:${runtimePeriodKey}`,
      periodKey: runtimePeriodKey,
    },
  };

  const snapshot = await buildWeeklySnapshot({
    userId: user.id,
    period,
  });

  const candidate = generateWeeklyDigestCandidate({
    input: runInput,
    snapshot,
  });

  const phoneResolution = await resolveUserPhone(
    {
      userId: user.id,
      clerkUserId: user.clerkId,
      fallbackUserPhone: user.phone,
      whatsappOptIn: user.whatsappOptIn,
    },
    { clerkPhoneSource }
  );

  const policy = await evaluateWhatsAppWeeklyDigestPolicy(
    {
      notificationKind: "weekly_digest",
      runInput,
      snapshot,
      phoneResolution,
    },
    {
      history: prismaNotificationPolicyHistory,
    }
  );

  const incomeMetric =
    snapshot.income.summaryMetrics.find(
      metric => metric.key === "total_income"
    ) ?? null;
  const expensesMetric =
    snapshot.expenses.summaryMetrics.find(
      metric => metric.key === "total_expenses"
    ) ?? null;
  const netMetric =
    snapshot.expenses.summaryMetrics.find(
      metric => metric.key === "net_cashflow"
    ) ?? null;
  const largestExpense =
    snapshot.expenses.breakdowns?.find(
      breakdown => breakdown.key === "largest_expense_category"
    )?.items?.[0] ?? null;

  const output = {
    request: {
      email: user.email,
      weekRef: period.weekRef,
      period: {
        startAt: period.startAt,
        endAt: period.endAt,
      },
    },
    user: {
      userId: user.id,
      whatsappOptIn: user.whatsappOptIn,
      phoneSource: user.phoneSource,
      phoneMasked: buildMask(user.phone),
    },
    stage_snapshot: {
      schemaVersion: snapshot.schemaVersion,
      income: {
        status: snapshot.income.status,
        totalIncome: incomeMetric,
      },
      expenses: {
        status: snapshot.expenses.status,
        totalExpenses: expensesMetric,
        netCashflow: netMetric,
        largestExpenseCategory: largestExpense,
      },
    },
    stage_candidate: {
      id: candidate.id,
      notificationKind: candidate.notificationKind,
      eligible: candidate.eligible,
      suppressionReasons: candidate.suppressionReasons ?? [],
      theme: candidate.theme,
      score: candidate.score,
      keyFacts: candidate.contentBrief.keyFacts,
      contentBrief: candidate.contentBrief,
      evidenceCount: candidate.evidence.length,
    },
    stage_phone_resolution: {
      status: phoneResolution.status,
      source: phoneResolution.source,
      consentState: phoneResolution.consentState,
      reasonCodes: phoneResolution.reasons,
      phoneMasked: buildMask(phoneResolution.phoneE164),
    },
    stage_policy: {
      allowed: policy.allowed,
      reasons: policy.reasons,
      facts: policy.facts,
      matchedHistory: policy.matchedHistory ?? null,
    },
  };

  console.log(JSON.stringify(output, null, 2));
})()
  .catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
