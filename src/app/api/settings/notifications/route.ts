import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
  Prisma,
} from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildNotificationSettingsSnapshot,
  resolveUserPhone,
  validateNotificationSettingsUpdate,
} from "@/lib/notifications";
import { hashNotificationRef } from "@/lib/notifications/observability";
import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { serializeNotificationSettings } from "@/lib/serializers";
import {
  normalizeNullablePhoneInput,
  updateNotificationSettingsSchema,
} from "@/lib/validations/notifications";
import { WEEKLY_DIGEST_NOTIFICATION_KIND } from "@/lib/notifications/settings/notification-preferences";
import { BLOCKED_WEEKLY_DIGEST_ENABLE_MESSAGE } from "@/lib/notifications/settings/validate-notification-settings-update";

export const dynamic = "force-dynamic";

const UNAUTHORIZED_MESSAGE = "Nao autorizado";
const USER_NOT_FOUND_MESSAGE = "Usuario nao encontrado";
const INVALID_REQUEST_MESSAGE = "Dados invalidos.";

type NotificationSettingsUser = Prisma.UserGetPayload<{
  include: {
    notificationPreferences: true;
  };
}>;

function buildSentryTags(stage: "load" | "validate" | "save") {
  return {
    feature: "notifications-settings",
    component: "settings-api",
    stage,
  };
}

function hashRef(value: string | null): string | null {
  return value ? hashNotificationRef(value) : null;
}

function getPersistedFallbackPhone(user: {
  phone: string | null;
  phoneSource: NotificationContactSource | null;
}) {
  return user.phoneSource === NotificationContactSource.USER_INPUT
    ? user.phone
    : null;
}

function resolveWeeklyDigestEnabled(user: NotificationSettingsUser): boolean {
  const weeklyPreference = user.notificationPreferences.find(
    preference =>
      preference.notificationKind === WEEKLY_DIGEST_NOTIFICATION_KIND
  );

  if (weeklyPreference) {
    return weeklyPreference.enabled;
  }

  return user.whatsappOptIn;
}

export async function GET() {
  let clerkId: string | null = null;
  let internalUserId: string | null = null;

  try {
    const authResult = await auth();
    clerkId = authResult.userId;

    if (!clerkId) {
      return new NextResponse(UNAUTHORIZED_MESSAGE, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId,
      },
      include: {
        notificationPreferences: true,
      },
    });

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    internalUserId = user.id;

    const snapshot = await buildNotificationSettingsSnapshot(
      {
        user,
        weeklyDigestEnabled: resolveWeeklyDigestEnabled(user),
      },
      {
        clerkPhoneSource,
      }
    );

    return NextResponse.json(serializeNotificationSettings(snapshot));
  } catch (error) {
    Sentry.captureException(error, {
      tags: buildSentryTags("load"),
      extra: {
        clerkUserRef: hashRef(clerkId),
        userRef: hashRef(internalUserId),
      },
    });

    console.error("[NOTIFICATION_SETTINGS_GET]", {
      clerkUserRef: hashRef(clerkId),
      userRef: hashRef(internalUserId),
      error: error instanceof Error ? error.message : String(error),
    });

    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function PATCH(request: Request) {
  let clerkId: string | null = null;
  let internalUserId: string | null = null;

  try {
    const authResult = await auth();
    clerkId = authResult.userId;

    if (!clerkId) {
      return new NextResponse(UNAUTHORIZED_MESSAGE, { status: 401 });
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return new NextResponse(INVALID_REQUEST_MESSAGE, { status: 400 });
    }

    const validationResult = updateNotificationSettingsSchema.safeParse(body);

    if (!validationResult.success) {
      return new NextResponse(
        validationResult.error.errors[0]?.message ?? INVALID_REQUEST_MESSAGE,
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: {
        clerkId,
      },
      include: {
        notificationPreferences: true,
      },
    });

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    internalUserId = user.id;

    const clerkCandidates = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: user.clerkId,
    });
    const cachedClerkPhoneSource = {
      getPhoneCandidates: async () => clerkCandidates,
    };

    const hasFallbackPhoneUpdate = Object.prototype.hasOwnProperty.call(
      validationResult.data,
      "fallbackPhone"
    );

    const fallbackPhone = hasFallbackPhoneUpdate
      ? normalizeNullablePhoneInput(validationResult.data.fallbackPhone ?? null)
      : getPersistedFallbackPhone(user);

    const currentWeeklyDigestEnabled = resolveWeeklyDigestEnabled(user);
    const targetWeeklyDigestEnabled =
      validationResult.data.notificationPreferences?.weekly_digest ??
      currentWeeklyDigestEnabled;

    console.info("notification_settings_save_attempt", {
      userRef: hashNotificationRef(user.id),
      sourceUsed: hasFallbackPhoneUpdate ? "user_input" : "unchanged",
      weeklyDigestEnabled: targetWeeklyDigestEnabled,
      hasPhoneUpdate: hasFallbackPhoneUpdate,
      hasPreferenceUpdate:
        validationResult.data.notificationPreferences?.weekly_digest !==
        undefined,
    });

    const nextState = await validateNotificationSettingsUpdate(
      {
        user,
        fallbackPhone,
        weeklyDigestEnabled: targetWeeklyDigestEnabled,
      },
      {
        clerkPhoneSource: cachedClerkPhoneSource,
      }
    );

    if (!nextState.success) {
      if (nextState.errorMessage === BLOCKED_WEEKLY_DIGEST_ENABLE_MESSAGE) {
        console.info("notification_settings_save_blocked_missing_phone", {
          userRef: hashNotificationRef(user.id),
          sourceUsed: "none",
          weeklyDigestEnabled: targetWeeklyDigestEnabled,
        });
      } else {
        console.info("notification_settings_save_validation_failed", {
          userRef: hashNotificationRef(user.id),
          reason: nextState.errorMessage,
        });
      }

      return new NextResponse(nextState.errorMessage, { status: 400 });
    }

    const currentResolution = await resolveUserPhone(
      {
        userId: user.id,
        clerkUserId: user.clerkId,
        fallbackUserPhone: getPersistedFallbackPhone(user),
        whatsappOptIn: currentWeeklyDigestEnabled,
      },
      {
        clerkPhoneSource: cachedClerkPhoneSource,
      }
    );

    const now = new Date();
    const optInChanged =
      currentWeeklyDigestEnabled !== targetWeeklyDigestEnabled;

    const updatedUser = await prisma.$transaction(async tx => {
      await tx.user.update({
        where: {
          id: user.id,
        },
        data: {
          phone: nextState.normalizedFallbackPhone,
          phoneSource: nextState.normalizedFallbackPhone
            ? NotificationContactSource.USER_INPUT
            : null,
          whatsappOptIn: targetWeeklyDigestEnabled,
          ...(targetWeeklyDigestEnabled
            ? optInChanged
              ? { whatsappOptInAt: now }
              : {}
            : { whatsappOptInAt: null }),
        },
      });

      await tx.notificationPreference.upsert({
        where: {
          userId_notificationKind: {
            userId: user.id,
            notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
          },
        },
        create: {
          userId: user.id,
          notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
          enabled: targetWeeklyDigestEnabled,
        },
        update: {
          enabled: targetWeeklyDigestEnabled,
        },
      });

      if (
        optInChanged &&
        (targetWeeklyDigestEnabled ||
          currentResolution.source === "clerk" ||
          currentResolution.source === "user_input")
      ) {
        await tx.notificationConsentEvent.create({
          data: {
            userId: user.id,
            channel: NotificationChannel.WHATSAPP,
            eventType: targetWeeklyDigestEnabled
              ? NotificationConsentEventType.OPT_IN
              : NotificationConsentEventType.OPT_OUT,
            source: targetWeeklyDigestEnabled
              ? (nextState.nextEffectivePhoneSource ??
                NotificationContactSource.USER_INPUT)
              : currentResolution.source === "clerk"
                ? NotificationContactSource.CLERK
                : NotificationContactSource.USER_INPUT,
            occurredAt: now,
          },
        });
      }

      const refreshedUser = await tx.user.findUnique({
        where: {
          id: user.id,
        },
        include: {
          notificationPreferences: true,
        },
      });

      if (!refreshedUser) {
        throw new Error("User disappeared during notification settings update");
      }

      return refreshedUser;
    });

    const updatedWeeklyDigestEnabled = resolveWeeklyDigestEnabled(updatedUser);
    const snapshot = await buildNotificationSettingsSnapshot(
      {
        user: updatedUser,
        weeklyDigestEnabled: updatedWeeklyDigestEnabled,
      },
      {
        clerkPhoneSource: cachedClerkPhoneSource,
      }
    );

    const sourceUsed =
      snapshot.effectivePhoneSource === "USER_INPUT"
        ? "user_input"
        : snapshot.effectivePhoneSource === "CLERK"
          ? "clerk"
          : "none";

    console.info("notification_settings_save_succeeded", {
      userRef: hashNotificationRef(user.id),
      sourceUsed,
      weeklyDigestEnabled: updatedWeeklyDigestEnabled,
      hasValidPhone: snapshot.hasValidPhone,
    });

    return NextResponse.json(serializeNotificationSettings(snapshot));
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return new NextResponse(INVALID_REQUEST_MESSAGE, { status: 400 });
    }

    Sentry.captureException(error, {
      tags: buildSentryTags("save"),
      extra: {
        clerkUserRef: hashRef(clerkId),
        userRef: hashRef(internalUserId),
      },
    });

    console.error("[NOTIFICATION_SETTINGS_PATCH]", {
      clerkUserRef: hashRef(clerkId),
      userRef: hashRef(internalUserId),
      error: error instanceof Error ? error.message : String(error),
    });

    return new NextResponse("Internal Error", { status: 500 });
  }
}
