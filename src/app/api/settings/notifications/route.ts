import {
  NotificationChannel,
  NotificationContactSource,
  NotificationConsentEventType,
  Prisma,
  type User,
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

export const dynamic = "force-dynamic";

const UNAUTHORIZED_MESSAGE = "Não autorizado";
const USER_NOT_FOUND_MESSAGE = "Usuário não encontrado";
const INVALID_REQUEST_MESSAGE = "Dados inválidos.";

type NotificationSettingsUserWithPreferences = Prisma.UserGetPayload<{
  include: {
    notificationPreferences: true;
  };
}>;

type SettingsLoadFailureClass = "schema_drift" | "auth" | "unknown";

function buildSentryTags(
  stage: "load" | "validate" | "save",
  failureClass?: SettingsLoadFailureClass
) {
  return {
    feature: "notifications-settings",
    component: "settings-api",
    stage,
    ...(failureClass ? { failure_class: failureClass } : {}),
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

function resolveWeeklyDigestEnabledFromPreferences(
  user: NotificationSettingsUserWithPreferences
): boolean {
  const weeklyPreference = user.notificationPreferences.find(
    preference =>
      preference.notificationKind === WEEKLY_DIGEST_NOTIFICATION_KIND
  );

  if (weeklyPreference) {
    return weeklyPreference.enabled;
  }

  return user.whatsappOptIn;
}

function isNotificationPreferenceSchemaDriftError(
  error: unknown
): error is Prisma.PrismaClientKnownRequestError {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code !== "P2021" && error.code !== "P2022") {
    return false;
  }

  const searchableMeta = [
    String(error.meta?.modelName ?? ""),
    String(error.meta?.table ?? ""),
    String(error.meta?.column ?? ""),
    String(error.meta?.cause ?? ""),
  ]
    .join(" ")
    .toLowerCase();

  const searchableMessage = error.message.toLowerCase();
  const searchableText = `${searchableMeta} ${searchableMessage}`;

  return [
    "notificationpreference",
    "notification_preferences",
    "notificationpreferences",
    "notification_preference",
  ].some(token => searchableText.includes(token));
}

function classifySettingsLoadFailure(error: unknown): SettingsLoadFailureClass {
  if (isNotificationPreferenceSchemaDriftError(error)) {
    return "schema_drift";
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes("auth") || message.includes("clerk")) {
      return "auth";
    }
  }

  return "unknown";
}

function getSafeErrorSummary(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim().slice(0, 160) || error.name;
  }

  if (typeof error === "string") {
    return error.trim().slice(0, 160);
  }

  return "Unknown settings load failure";
}

function getPrismaCode(error: unknown): string | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code;
  }

  return null;
}

function reportSettingsLoadFailure(params: {
  clerkId: string | null;
  internalUserId: string | null;
  error: unknown;
  failureClass: SettingsLoadFailureClass;
}) {
  const clerkUserRef = hashRef(params.clerkId);
  const userRef = hashRef(params.internalUserId);
  const prismaCode = getPrismaCode(params.error);
  const errorSummary = getSafeErrorSummary(params.error);

  Sentry.captureException(params.error, {
    tags: buildSentryTags("load", params.failureClass),
    extra: {
      clerkUserRef,
      userRef,
      failureClass: params.failureClass,
      prismaCode,
      errorSummary,
    },
  });

  console.error("notification_settings_get_failed", {
    clerkUserRef,
    userRef,
    failureClass: params.failureClass,
    prismaCode,
    errorSummary,
  });
}

async function loadUserForNotificationSettings(clerkId: string): Promise<{
  user: User | null;
  weeklyDigestEnabled: boolean;
  schemaDriftError: Prisma.PrismaClientKnownRequestError | null;
}> {
  try {
    const user = await prisma.user.findUnique({
      where: {
        clerkId,
      },
      include: {
        notificationPreferences: true,
      },
    });

    if (!user) {
      return {
        user: null,
        weeklyDigestEnabled: false,
        schemaDriftError: null,
      };
    }

    return {
      user,
      weeklyDigestEnabled: resolveWeeklyDigestEnabledFromPreferences(user),
      schemaDriftError: null,
    };
  } catch (error) {
    if (!isNotificationPreferenceSchemaDriftError(error)) {
      throw error;
    }

    const legacySafeUser = await prisma.user.findUnique({
      where: {
        clerkId,
      },
    });

    if (!legacySafeUser) {
      return {
        user: null,
        weeklyDigestEnabled: false,
        schemaDriftError: error,
      };
    }

    return {
      user: legacySafeUser,
      weeklyDigestEnabled: legacySafeUser.whatsappOptIn,
      schemaDriftError: error,
    };
  }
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

    const { user, weeklyDigestEnabled, schemaDriftError } =
      await loadUserForNotificationSettings(clerkId);

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    internalUserId = user.id;

    if (schemaDriftError) {
      reportSettingsLoadFailure({
        clerkId,
        internalUserId,
        error: schemaDriftError,
        failureClass: "schema_drift",
      });
    }

    const snapshot = await buildNotificationSettingsSnapshot(
      {
        user,
        weeklyDigestEnabled,
      },
      {
        clerkPhoneSource,
      }
    );

    return NextResponse.json(serializeNotificationSettings(snapshot));
  } catch (error) {
    const failureClass = classifySettingsLoadFailure(error);

    reportSettingsLoadFailure({
      clerkId,
      internalUserId,
      error,
      failureClass,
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

    const currentWeeklyDigestEnabled =
      resolveWeeklyDigestEnabledFromPreferences(user);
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
      if (nextState.errorCode === "PHONE_REQUIRED_TO_ENABLE_WEEKLY_DIGEST") {
        console.info("notification_settings_save_blocked_missing_phone", {
          userRef: hashNotificationRef(user.id),
          sourceUsed: "none",
          weeklyDigestEnabled: targetWeeklyDigestEnabled,
        });
      } else {
        console.info("notification_settings_save_validation_failed", {
          userRef: hashNotificationRef(user.id),
          reasonCode: nextState.errorCode,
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

      const persistedUser = await tx.user.update({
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
        include: {
          notificationPreferences: true,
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

      return persistedUser;
    });

    const updatedWeeklyDigestEnabled =
      resolveWeeklyDigestEnabledFromPreferences(updatedUser);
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
