import { NotificationContactSource, Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import type { ResolveUserPhoneOutput } from "@/lib/notifications/phone-resolver";
import { applyWeeklyDigestAutoOptIn } from "@/lib/notifications/settings/auto-opt-in";
import { chunkItems } from "./chunk-items";
import {
  buildWeeklyDigestSentryTags,
  hashNotificationRef,
  WEEKLY_DIGEST_COMPONENT,
  WEEKLY_DIGEST_STAGE,
} from "../observability";
import { resolveUserPhone } from "../phone-resolver";

export type WeeklyDigestSchedulerAudienceUser = {
  id: string;
  clerkId: string | null;
  phone: string | null;
  phoneSource: NotificationContactSource | null;
  whatsappOptIn: boolean;
};

type WeeklyDigestSchedulerAudienceQueryClient = PrismaClient;

const WEEKLY_DIGEST_AUDIENCE_PAGE_SIZE = 500;

export type WeeklyDigestSchedulerAudienceStats = {
  audienceSizeBeforePrefilter: number;
  audienceSizeAfterPrefilter: number;
  materializedPhoneCount: number;
  excludedByConsentCount: number;
  excludedByContactCount: number;
};

export type WeeklyDigestSchedulerAudiencePrefilterResult = {
  users: WeeklyDigestSchedulerAudienceUser[];
  stats: WeeklyDigestSchedulerAudienceStats;
  resolvedPhonesByUserId: Record<string, ResolveUserPhoneOutput>;
};

type WeeklyDigestAudienceLogger = Pick<Console, "info" | "warn" | "error">;

function isPersistedPhonePresent(
  user: WeeklyDigestSchedulerAudienceUser
): boolean {
  return typeof user.phone === "string" && user.phone.trim().length > 0;
}

function buildPersistedPhoneResolution(
  user: WeeklyDigestSchedulerAudienceUser
): ResolveUserPhoneOutput {
  const source =
    user.phoneSource === NotificationContactSource.CLERK
      ? "clerk"
      : "user_input";

  return {
    phoneE164: user.phone,
    source,
    status: "resolved",
    reasons: [
      "WHATSAPP_OPT_IN_PRESENT",
      "USER_PHONE_PRESENT",
      source === "clerk"
        ? "PHONE_RESOLVED_FROM_CLERK"
        : "PHONE_RESOLVED_FROM_USER_INPUT",
    ],
    consentState: "opted_in",
  };
}

async function updatePersistedClerkPhone(params: {
  prismaClient: WeeklyDigestSchedulerAudienceQueryClient;
  updates: Array<{
    userId: string;
    phoneE164: string;
  }>;
}): Promise<void> {
  if (params.updates.length === 0) {
    return;
  }

  const valueRows = Prisma.join(
    params.updates.map(
      update => Prisma.sql`(${update.userId}, ${update.phoneE164})`
    )
  );

  await params.prismaClient.$executeRaw(
    Prisma.sql`
      UPDATE "User" AS u
      SET
        phone = v.phone,
        "phoneSource" = ${NotificationContactSource.CLERK}::"NotificationContactSource"
      FROM (VALUES ${valueRows}) AS v(id, phone)
      WHERE u.id = v.id
    `
  );
}

export async function fetchWeeklyDigestAudienceUsers(params: {
  prismaClient: WeeklyDigestSchedulerAudienceQueryClient;
}): Promise<WeeklyDigestSchedulerAudienceUser[]> {
  const prismaClient = params.prismaClient;
  const users: WeeklyDigestSchedulerAudienceUser[] = [];
  let cursor: { id: string } | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await prismaClient.user.findMany({
      where: {
        OR: [{ phone: { not: null } }, { whatsappOptIn: true }],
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
      take: WEEKLY_DIGEST_AUDIENCE_PAGE_SIZE,
      ...(cursor ? { cursor, skip: 1 } : {}),
    });

    users.push(...page);

    if (page.length < WEEKLY_DIGEST_AUDIENCE_PAGE_SIZE) {
      hasMore = false;
      continue;
    }

    cursor = { id: page[page.length - 1]!.id };
  }

  return users;
}

export async function prefilterWeeklyDigestSchedulerAudience(params: {
  users: WeeklyDigestSchedulerAudienceUser[];
  clerkPhoneSource: ClerkPhoneSourcePort;
  prismaClient: WeeklyDigestSchedulerAudienceQueryClient;
  concurrencyLimit: number;
  captureException: typeof Sentry.captureException;
  logger: WeeklyDigestAudienceLogger;
}): Promise<WeeklyDigestSchedulerAudiencePrefilterResult> {
  const stats: WeeklyDigestSchedulerAudienceStats = {
    audienceSizeBeforePrefilter: params.users.length,
    audienceSizeAfterPrefilter: 0,
    materializedPhoneCount: 0,
    excludedByConsentCount: 0,
    excludedByContactCount: 0,
  };

  const eligibleUsers: WeeklyDigestSchedulerAudienceUser[] = [];
  const resolvedPhonesByUserId: Record<string, ResolveUserPhoneOutput> = {};
  const persistedPhoneUpdates: Array<{
    userId: string;
    phoneE164: string;
  }> = [];
  const userChunks = chunkItems(params.users, params.concurrencyLimit);

  for (const userChunk of userChunks) {
    const chunkResults = await Promise.all(
      userChunk.map(async initialUser => {
        let user = initialUser;

        if (!user.whatsappOptIn) {
          // Auto-opt-in: users with a persisted Clerk phone who have never
          // explicitly opted out are eligible for the weekly digest.
          if (
            user.phone &&
            user.phoneSource === NotificationContactSource.CLERK
          ) {
            const autoOptInResult = await applyWeeklyDigestAutoOptIn({
              userId: user.id,
              phoneSource: NotificationContactSource.CLERK,
              prismaClient: params.prismaClient,
            });

            if (!autoOptInResult.applied) {
              return {
                user: null as WeeklyDigestSchedulerAudienceUser | null,
                resolution: null as ResolveUserPhoneOutput | null,
                excludedByConsent: 1,
                excludedByContact: 0,
                materializedPhone: 0,
                persistedPhoneUpdate: null as {
                  userId: string;
                  phoneE164: string;
                } | null,
              };
            }

            // Reflect the new opt-in state in the local snapshot.
            user = { ...user, whatsappOptIn: true };
          } else {
            return {
              user: null as WeeklyDigestSchedulerAudienceUser | null,
              resolution: null as ResolveUserPhoneOutput | null,
              excludedByConsent: 1,
              excludedByContact: 0,
              materializedPhone: 0,
              persistedPhoneUpdate: null as {
                userId: string;
                phoneE164: string;
              } | null,
            };
          }
        }

        if (isPersistedPhonePresent(user)) {
          const resolution = buildPersistedPhoneResolution(user);
          return {
            user,
            resolution,
            excludedByConsent: 0,
            excludedByContact: 0,
            materializedPhone: 0,
            persistedPhoneUpdate: null,
          };
        }

        if (!user.clerkId) {
          return {
            user: null,
            resolution: null,
            excludedByConsent: 0,
            excludedByContact: 1,
            materializedPhone: 0,
            persistedPhoneUpdate: null,
          };
        }

        try {
          const phoneResolution = await resolveUserPhone(
            {
              userId: user.id,
              clerkUserId: user.clerkId,
              fallbackUserPhone: null,
              whatsappOptIn: user.whatsappOptIn,
            },
            {
              clerkPhoneSource: params.clerkPhoneSource,
            }
          );

          if (
            phoneResolution.status === "resolved" &&
            phoneResolution.source === "clerk" &&
            phoneResolution.phoneE164
          ) {
            const shouldPersistPhone =
              user.phone !== phoneResolution.phoneE164 ||
              user.phoneSource !== NotificationContactSource.CLERK;

            return {
              user: {
                ...user,
                phone: phoneResolution.phoneE164,
                phoneSource: NotificationContactSource.CLERK,
              },
              resolution: phoneResolution,
              excludedByConsent: 0,
              excludedByContact: 0,
              materializedPhone: 1,
              persistedPhoneUpdate: shouldPersistPhone
                ? {
                    userId: user.id,
                    phoneE164: phoneResolution.phoneE164,
                  }
                : null,
            };
          }

          return {
            user: null,
            resolution: null,
            excludedByConsent: 0,
            excludedByContact: 1,
            materializedPhone: 0,
            persistedPhoneUpdate: null,
          };
        } catch (error) {
          params.captureException(error, {
            level: "warning",
            tags: buildWeeklyDigestSentryTags({
              component: WEEKLY_DIGEST_COMPONENT.scheduler,
              stage: WEEKLY_DIGEST_STAGE.materializePhone,
            }),
            extra: {
              userRef: hashNotificationRef(user.id),
            },
          });
          params.logger.warn(
            "[weekly-digest-scheduler] phone_materialization_failed",
            {
              component: WEEKLY_DIGEST_COMPONENT.scheduler,
              notificationKind: "weekly_digest",
              stage: WEEKLY_DIGEST_STAGE.materializePhone,
              userRef: hashNotificationRef(user.id),
            }
          );
          return {
            user: null,
            resolution: null,
            excludedByConsent: 0,
            excludedByContact: 1,
            materializedPhone: 0,
            persistedPhoneUpdate: null,
          };
        }
      })
    );

    for (const result of chunkResults) {
      stats.excludedByConsentCount += result.excludedByConsent;
      stats.excludedByContactCount += result.excludedByContact;
      stats.materializedPhoneCount += result.materializedPhone;

      if (result.user) {
        eligibleUsers.push(result.user);
      }

      if (result.user && result.resolution) {
        resolvedPhonesByUserId[result.user.id] = result.resolution;
      }

      if (result.persistedPhoneUpdate) {
        persistedPhoneUpdates.push(result.persistedPhoneUpdate);
      }
    }
  }

  await updatePersistedClerkPhone({
    prismaClient: params.prismaClient,
    updates: persistedPhoneUpdates,
  });

  stats.audienceSizeAfterPrefilter = eligibleUsers.length;

  return {
    users: eligibleUsers,
    stats,
    resolvedPhonesByUserId,
  };
}
