#!/usr/bin/env tsx

import "./load-env";

import * as Sentry from "@sentry/nextjs";
import { NotificationContactSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { hashNotificationRef } from "@/lib/notifications/observability";
import { normalizePhone } from "@/lib/notifications/phone-resolver";
import { applyWeeklyDigestAutoOptIn } from "@/lib/notifications/settings/auto-opt-in";

type BackfillUser = {
  id: string;
  clerkId: string | null;
  phone: string | null;
  phoneSource: NotificationContactSource | null;
  whatsappOptIn: boolean;
};

type BackfillSummary = {
  dryRun: boolean;
  processed: number;
  optedIn: number;
  persistedClerkPhone: number;
  skippedNoPhone: number;
  skippedIntentionalOptOut: number;
  clerkLookupFailures: number;
};

const PAGE_SIZE = 500;
const CLERK_LOOKUP_BATCH_SIZE = 20;
const CLERK_LOOKUP_PAUSE_MS = 100;

function parseArgs(argv: string[]): { dryRun: boolean } {
  return {
    dryRun: argv.includes("--dry-run"),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getErrorSummary(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim().slice(0, 160) || error.name;
  }

  if (typeof error === "string") {
    return error.trim().slice(0, 160);
  }

  return "Unknown backfill failure";
}

async function fetchUsersPage(cursor?: {
  id: string;
}): Promise<BackfillUser[]> {
  return prisma.user.findMany({
    where: {
      whatsappOptIn: false,
    },
    select: {
      id: true,
      clerkId: true,
      phone: true,
      phoneSource: true,
      whatsappOptIn: true,
    },
    orderBy: {
      id: "asc",
    },
    take: PAGE_SIZE,
    ...(cursor ? { cursor, skip: 1 } : {}),
  });
}

async function resolveClerkPhones(
  users: BackfillUser[],
  summary: BackfillSummary
): Promise<Map<string, string>> {
  const phonesByUserId = new Map<string, string>();

  for (let index = 0; index < users.length; index += CLERK_LOOKUP_BATCH_SIZE) {
    const batch = users.slice(index, index + CLERK_LOOKUP_BATCH_SIZE);

    await Promise.all(
      batch.map(async user => {
        try {
          const candidates = await clerkPhoneSource.getPhoneCandidates({
            clerkUserId: user.clerkId,
          });

          if (candidates.status === "error") {
            summary.clerkLookupFailures += 1;
            return;
          }

          for (const candidate of candidates.candidates) {
            const normalized = normalizePhone(candidate.rawPhone);

            if (normalized.status === "normalized") {
              phonesByUserId.set(user.id, normalized.phoneE164);
              return;
            }
          }
        } catch (error) {
          summary.clerkLookupFailures += 1;
          Sentry.captureException(error, {
            tags: {
              feature: "notifications-weekly-digest",
              component: "backfill",
              stage: "auto_opt_in",
            },
            extra: {
              userRef: hashNotificationRef(user.id),
              errorSummary: getErrorSummary(error),
            },
          });
        }
      })
    );

    if (index + CLERK_LOOKUP_BATCH_SIZE < users.length) {
      await sleep(CLERK_LOOKUP_PAUSE_MS);
    }
  }

  return phonesByUserId;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const summary: BackfillSummary = {
    dryRun: args.dryRun,
    processed: 0,
    optedIn: 0,
    persistedClerkPhone: 0,
    skippedNoPhone: 0,
    skippedIntentionalOptOut: 0,
    clerkLookupFailures: 0,
  };

  let cursor: { id: string } | undefined;
  let hasMore = true;

  while (hasMore) {
    const users = await fetchUsersPage(cursor);

    if (users.length === 0) {
      break;
    }

    const usersNeedingClerkLookup: BackfillUser[] = [];
    const existingPhonesByUserId = new Map<string, string>();

    for (const user of users) {
      const normalized = normalizePhone(user.phone);

      if (normalized.status === "normalized") {
        existingPhonesByUserId.set(user.id, normalized.phoneE164);
      } else {
        usersNeedingClerkLookup.push(user);
      }
    }

    const clerkPhonesByUserId = await resolveClerkPhones(
      usersNeedingClerkLookup,
      summary
    );

    for (const user of users) {
      summary.processed += 1;

      const existingPhone = existingPhonesByUserId.get(user.id);
      const clerkPhone = clerkPhonesByUserId.get(user.id);

      if (!existingPhone && !clerkPhone) {
        summary.skippedNoPhone += 1;
        continue;
      }

      if (!existingPhone && clerkPhone) {
        if (!args.dryRun) {
          try {
            await prisma.user.update({
              where: { id: user.id },
              data: {
                phone: clerkPhone,
                phoneSource: NotificationContactSource.CLERK,
              },
            });
          } catch (error) {
            Sentry.captureException(error, {
              tags: {
                feature: "notifications-weekly-digest",
                component: "backfill",
                stage: "persist_clerk_phone",
              },
              extra: {
                userRef: hashNotificationRef(user.id),
                errorSummary: getErrorSummary(error),
              },
            });
            console.error("backfill_persist_clerk_phone_failed", {
              userRef: hashNotificationRef(user.id),
              errorSummary: getErrorSummary(error),
            });
          }
        }
        summary.persistedClerkPhone += 1;
        continue;
      }

      const phoneE164 = existingPhone!;

      if (args.dryRun) {
        summary.optedIn += 1;
        continue;
      }

      try {
        const result = await prisma.$transaction(tx =>
          applyWeeklyDigestAutoOptIn({
            tx,
            userId: user.id,
            phoneE164,
            source: NotificationContactSource.USER_INPUT,
            isAlreadyOptedIn: user.whatsappOptIn,
            persistPhone: false,
          })
        );

        if (result.applied) {
          summary.optedIn += 1;
        } else if (result.reason === "intentional_opt_out") {
          summary.skippedIntentionalOptOut += 1;
        } else if (result.reason === "missing_valid_phone") {
          summary.skippedNoPhone += 1;
        }
      } catch (error) {
        Sentry.captureException(error, {
          tags: {
            feature: "notifications-weekly-digest",
            component: "backfill",
            stage: "auto_opt_in",
          },
          extra: {
            userRef: hashNotificationRef(user.id),
            errorSummary: getErrorSummary(error),
          },
        });
        console.error("weekly_digest_auto_opt_in_failed", {
          userRef: hashNotificationRef(user.id),
          errorSummary: getErrorSummary(error),
        });
      }
    }

    if (users.length < PAGE_SIZE) {
      hasMore = false;
      continue;
    }

    cursor = { id: users[users.length - 1]!.id };
  }

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch(async error => {
    Sentry.captureException(error, {
      tags: {
        feature: "notifications-weekly-digest",
        component: "backfill",
        stage: "auto_opt_in",
      },
      extra: {
        errorSummary: getErrorSummary(error),
      },
    });
    console.error("backfill_whatsapp_opt_in_failed", {
      errorSummary: getErrorSummary(error),
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
