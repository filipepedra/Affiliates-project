import { NotificationContactSource } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import {
  buildWeeklyDigestSentryTags,
  hashNotificationUserRef,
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

type WeeklyDigestSchedulerAudienceQueryClient = {
  user: {
    findMany: (...args: any[]) => Promise<WeeklyDigestSchedulerAudienceUser[]>;
    update: (...args: any[]) => Promise<unknown>;
  };
};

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
};

type WeeklyDigestAudienceLogger = Pick<Console, "info" | "warn" | "error">;

function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) {
    throw new Error("chunkSize must be greater than zero");
  }

  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
}

function isPersistedPhonePresent(user: WeeklyDigestSchedulerAudienceUser): boolean {
  return typeof user.phone === "string" && user.phone.trim().length > 0;
}

async function updatePersistedClerkPhone(params: {
  prismaClient: WeeklyDigestSchedulerAudienceQueryClient;
  userId: string;
  phoneE164: string;
}): Promise<void> {
  await params.prismaClient.user.update({
    where: {
      id: params.userId,
    },
    data: {
      phone: params.phoneE164,
      phoneSource: NotificationContactSource.CLERK,
    },
  });
}

export async function fetchWeeklyDigestAudienceUsers(params: {
  prismaClient?: WeeklyDigestSchedulerAudienceQueryClient;
}): Promise<WeeklyDigestSchedulerAudienceUser[]> {
  const prismaClient = params.prismaClient;

  if (!prismaClient) {
    throw new Error("prismaClient is required to fetch weekly digest audience");
  }

  return prismaClient.user.findMany({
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
  });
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
  const userChunks = chunkItems(params.users, params.concurrencyLimit);

  for (const userChunk of userChunks) {
    const chunkResults = await Promise.all(
      userChunk.map(async user => {
        if (!user.whatsappOptIn) {
          stats.excludedByConsentCount += 1;
          return null;
        }

        if (isPersistedPhonePresent(user)) {
          return user;
        }

        if (!user.clerkId) {
          stats.excludedByContactCount += 1;
          return null;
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
            if (
              user.phone !== phoneResolution.phoneE164 ||
              user.phoneSource !== NotificationContactSource.CLERK
            ) {
              await updatePersistedClerkPhone({
                prismaClient: params.prismaClient,
                userId: user.id,
                phoneE164: phoneResolution.phoneE164,
              });
            }

            stats.materializedPhoneCount += 1;
            return {
              ...user,
              phone: phoneResolution.phoneE164,
              phoneSource: NotificationContactSource.CLERK,
            };
          }

          stats.excludedByContactCount += 1;
          return null;
        } catch (error) {
          stats.excludedByContactCount += 1;
          params.captureException(error, {
            level: "warning",
            tags: buildWeeklyDigestSentryTags({
              component: WEEKLY_DIGEST_COMPONENT.scheduler,
              stage: WEEKLY_DIGEST_STAGE.materializePhone,
            }),
            extra: {
              userRef: hashNotificationUserRef(user.id),
            },
          });
          params.logger.warn("[weekly-digest-scheduler] phone_materialization_failed", {
            component: WEEKLY_DIGEST_COMPONENT.scheduler,
            notificationKind: "weekly_digest",
            stage: WEEKLY_DIGEST_STAGE.materializePhone,
            userRef: hashNotificationUserRef(user.id),
          });
          return null;
        }
      })
    );

    for (const chunkResult of chunkResults) {
      if (chunkResult) {
        eligibleUsers.push(chunkResult);
      }
    }
  }

  stats.audienceSizeAfterPrefilter = eligibleUsers.length;

  return {
    users: eligibleUsers,
    stats,
  };
}
