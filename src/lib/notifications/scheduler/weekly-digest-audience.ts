import { NotificationContactSource } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import type { ResolveUserPhoneOutput } from "@/lib/notifications/phone-resolver";
import {
  applyWeeklyDigestAutoOptIn,
  hasIntentionalWhatsAppOptOut,
} from "@/lib/notifications/settings/auto-opt-in";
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
      user.whatsappOptIn
        ? "WHATSAPP_OPT_IN_PRESENT"
        : "WHATSAPP_OPT_IN_MISSING",
      "USER_PHONE_PRESENT",
      source === "clerk"
        ? "PHONE_RESOLVED_FROM_CLERK"
        : "PHONE_RESOLVED_FROM_USER_INPUT",
    ],
    consentState: "opted_in",
  };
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

async function autoOptInWeeklyDigestAudienceUser(params: {
  prismaClient: WeeklyDigestSchedulerAudienceQueryClient;
  user: WeeklyDigestSchedulerAudienceUser;
  phoneE164: string;
  source:
    | typeof NotificationContactSource.USER_INPUT
    | typeof NotificationContactSource.CLERK;
  logger: WeeklyDigestAudienceLogger;
}): Promise<"applied" | "intentional_opt_out" | "skipped"> {
  return params.prismaClient.$transaction(async tx => {
    const result = await applyWeeklyDigestAutoOptIn({
      tx,
      userId: params.user.id,
      phoneE164: params.phoneE164,
      source: params.source,
      isAlreadyOptedIn: params.user.whatsappOptIn,
      persistPhone:
        params.user.phone !== params.phoneE164 ||
        params.user.phoneSource !== params.source,
    });

    if (result.applied) {
      params.logger.info("[weekly-digest-scheduler] auto_opt_in_applied", {
        event: "weekly_digest_auto_opt_in_applied",
        component: WEEKLY_DIGEST_COMPONENT.scheduler,
        notificationKind: "weekly_digest",
        stage: "auto_opt_in",
        source: params.source,
        userRef: hashNotificationRef(params.user.id),
      });

      return "applied";
    }

    if (result.reason === "intentional_opt_out") {
      params.logger.info(
        "[weekly-digest-scheduler] auto_opt_in_skipped_intentional_opt_out",
        {
          event: "weekly_digest_auto_opt_in_skipped_intentional_opt_out",
          component: WEEKLY_DIGEST_COMPONENT.scheduler,
          notificationKind: "weekly_digest",
          stage: "auto_opt_in",
          userRef: hashNotificationRef(params.user.id),
        }
      );

      return "intentional_opt_out";
    }

    return "skipped";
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
  const resolvedPhonesByUserId: Record<string, ResolveUserPhoneOutput> = {};
  const userChunks = chunkItems(params.users, params.concurrencyLimit);

  for (const userChunk of userChunks) {
    const chunkResults = await Promise.all(
      userChunk.map(async user => {
        if (isPersistedPhonePresent(user)) {
          const resolution = buildPersistedPhoneResolution(user);

          if (!user.whatsappOptIn) {
            const source =
              user.phoneSource === NotificationContactSource.CLERK
                ? NotificationContactSource.CLERK
                : NotificationContactSource.USER_INPUT;

            try {
              const optInResult = await autoOptInWeeklyDigestAudienceUser({
                prismaClient: params.prismaClient,
                user,
                phoneE164: user.phone!,
                source,
                logger: params.logger,
              });

              if (optInResult === "intentional_opt_out") {
                return {
                  user: null as WeeklyDigestSchedulerAudienceUser | null,
                  resolution: null as ResolveUserPhoneOutput | null,
                  excludedByConsent: 1,
                  excludedByContact: 0,
                  materializedPhone: 0,
                };
              }

              if (optInResult === "applied") {
                return {
                  user: {
                    ...user,
                    whatsappOptIn: true,
                  },
                  resolution: {
                    ...resolution,
                    consentState: "opted_in" as const,
                  },
                  excludedByConsent: 0,
                  excludedByContact: 0,
                  materializedPhone: 0,
                };
              }
            } catch (error) {
              params.captureException(error, {
                level: "warning",
                tags: buildWeeklyDigestSentryTags({
                  component: WEEKLY_DIGEST_COMPONENT.scheduler,
                  stage: "auto_opt_in",
                }),
                extra: {
                  userRef: hashNotificationRef(user.id),
                },
              });
              params.logger.warn(
                "[weekly-digest-scheduler] auto_opt_in_failed",
                {
                  event: "weekly_digest_auto_opt_in_failed",
                  component: WEEKLY_DIGEST_COMPONENT.scheduler,
                  notificationKind: "weekly_digest",
                  stage: "auto_opt_in",
                  userRef: hashNotificationRef(user.id),
                }
              );

              return {
                user: null,
                resolution: null,
                excludedByConsent: 0,
                excludedByContact: 1,
                materializedPhone: 0,
              };
            }
          }

          if (
            await hasIntentionalWhatsAppOptOut({
              tx: params.prismaClient,
              userId: user.id,
            })
          ) {
            params.logger.info(
              "[weekly-digest-scheduler] auto_opt_in_skipped_intentional_opt_out",
              {
                event: "weekly_digest_auto_opt_in_skipped_intentional_opt_out",
                component: WEEKLY_DIGEST_COMPONENT.scheduler,
                notificationKind: "weekly_digest",
                stage: "auto_opt_in",
                userRef: hashNotificationRef(user.id),
              }
            );

            return {
              user: null,
              resolution: null,
              excludedByConsent: 1,
              excludedByContact: 0,
              materializedPhone: 0,
            };
          }

          return {
            user,
            resolution,
            excludedByConsent: 0,
            excludedByContact: 0,
            materializedPhone: 0,
          };
        }

        if (!user.clerkId) {
          return {
            user: null,
            resolution: null,
            excludedByConsent: 0,
            excludedByContact: 1,
            materializedPhone: 0,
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
            if (!user.whatsappOptIn) {
              const optInResult = await autoOptInWeeklyDigestAudienceUser({
                prismaClient: params.prismaClient,
                user,
                phoneE164: phoneResolution.phoneE164,
                source: NotificationContactSource.CLERK,
                logger: params.logger,
              });

              if (optInResult === "intentional_opt_out") {
                return {
                  user: null,
                  resolution: null,
                  excludedByConsent: 1,
                  excludedByContact: 0,
                  materializedPhone: 0,
                };
              }

              if (optInResult !== "applied") {
                return {
                  user: null,
                  resolution: null,
                  excludedByConsent: 0,
                  excludedByContact: 1,
                  materializedPhone: 0,
                };
              }
            } else if (
              await hasIntentionalWhatsAppOptOut({
                tx: params.prismaClient,
                userId: user.id,
              })
            ) {
              params.logger.info(
                "[weekly-digest-scheduler] auto_opt_in_skipped_intentional_opt_out",
                {
                  event:
                    "weekly_digest_auto_opt_in_skipped_intentional_opt_out",
                  component: WEEKLY_DIGEST_COMPONENT.scheduler,
                  notificationKind: "weekly_digest",
                  stage: "auto_opt_in",
                  userRef: hashNotificationRef(user.id),
                }
              );

              return {
                user: null,
                resolution: null,
                excludedByConsent: 1,
                excludedByContact: 0,
                materializedPhone: 0,
              };
            }

            await params.prismaClient.user.update({
              where: {
                id: user.id,
              },
              data: {
                phone: phoneResolution.phoneE164,
                phoneSource: NotificationContactSource.CLERK,
              },
            });

            return {
              user: {
                ...user,
                phone: phoneResolution.phoneE164,
                phoneSource: NotificationContactSource.CLERK,
                whatsappOptIn: true,
              },
              resolution: phoneResolution,
              excludedByConsent: 0,
              excludedByContact: 0,
              materializedPhone: 1,
            };
          }

          return {
            user: null,
            resolution: null,
            excludedByConsent: 0,
            excludedByContact: 1,
            materializedPhone: 0,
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
    }
  }

  stats.audienceSizeAfterPrefilter = eligibleUsers.length;

  return {
    users: eligibleUsers,
    stats,
    resolvedPhonesByUserId,
  };
}
