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
import {
  applyWeeklyDigestAutoOptIn,
  hasIntentionalWhatsAppOptOut,
} from "@/lib/notifications/settings/auto-opt-in";

export const dynamic = "force-dynamic";

const UNAUTHORIZED_MESSAGE = "Não autorizado";
const USER_NOT_FOUND_MESSAGE = "Usuário não encontrado";
const INVALID_REQUEST_MESSAGE = "Dados inválidos.";

type NotificationPreferenceRecord = {
  notificationKind: string;
  enabled: boolean;
};

type NotificationSettingsUser = User & {
  notificationPreferences?: NotificationPreferenceRecord[];
};

type NotificationPreferenceDelegate = {
  upsert(args: {
    where: {
      userId_notificationKind: {
        userId: string;
        notificationKind: string;
      };
    };
    create: {
      userId: string;
      notificationKind: string;
      enabled: boolean;
    };
    update: {
      enabled: boolean;
    };
  }): Promise<unknown>;
};

function hasNotificationPreferenceDelegate(
  value: unknown
): value is { notificationPreference: NotificationPreferenceDelegate } {
  if (!value || typeof value !== "object") {
    return false;
  }

  const maybeDelegate = (
    value as {
      notificationPreference?: {
        upsert?: unknown;
      };
    }
  ).notificationPreference;

  return Boolean(
    maybeDelegate &&
    typeof maybeDelegate === "object" &&
    typeof maybeDelegate.upsert === "function"
  );
}

async function findUserWithNotificationPreferences(
  clerkId: string
): Promise<NotificationSettingsUser | null> {
  return (
    prisma.user.findUnique as unknown as (
      args: unknown
    ) => Promise<NotificationSettingsUser | null>
  )({
    where: {
      clerkId,
    },
    include: {
      notificationPreferences: true,
    },
  });
}

function buildNotificationPreferenceSearchableText(
  message: string,
  meta?: {
    modelName?: unknown;
    table?: unknown;
    column?: unknown;
    cause?: unknown;
  }
) {
  const searchableMeta = [
    String(meta?.modelName ?? ""),
    String(meta?.table ?? ""),
    String(meta?.column ?? ""),
    String(meta?.cause ?? ""),
  ]
    .join(" ")
    .toLowerCase();

  return `${searchableMeta} ${message.toLowerCase()}`;
}

function hasNotificationPreferenceMarker(searchableText: string): boolean {
  return (
    /(^|[^a-z0-9])notificationpreferences([^a-z0-9]|$)/.test(searchableText) ||
    /(^|[^a-z0-9])notificationpreference([^a-z0-9]|$)/.test(searchableText) ||
    /(^|[^a-z0-9])notification_preferences([^a-z0-9]|$)/.test(searchableText) ||
    /(^|[^a-z0-9])notification_preference([^a-z0-9]|$)/.test(searchableText)
  );
}

function isNotificationPreferenceValidationDriftError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientValidationError)) {
    return false;
  }

  return hasNotificationPreferenceMarker(
    buildNotificationPreferenceSearchableText(error.message)
  );
}

function isNotificationPreferenceDelegateDriftError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  if (!(error instanceof TypeError)) {
    return false;
  }

  return error.message.includes("notificationPreference");
}

function canPersistNotificationPreference(args: {
  schemaDriftError: Prisma.PrismaClientKnownRequestError | Error | null;
  transactionClient: unknown;
}): args is {
  schemaDriftError: null;
  transactionClient: { notificationPreference: NotificationPreferenceDelegate };
} {
  if (args.schemaDriftError) {
    return false;
  }

  return hasNotificationPreferenceDelegate(args.transactionClient);
}

type SettingsLoadFailureClass = "schema_drift" | "unknown";

function buildSentryTags(
  stage: "load" | "validate" | "save" | "auto_opt_in",
  failureClass?: SettingsLoadFailureClass
) {
  return {
    feature:
      stage === "auto_opt_in"
        ? "notifications-weekly-digest"
        : "notifications-settings",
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
  user: NotificationSettingsUser
): boolean {
  const preferences = Array.isArray(user.notificationPreferences)
    ? user.notificationPreferences
    : [];
  const weeklyPreference = preferences.find(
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
): error is Prisma.PrismaClientKnownRequestError | Error {
  if (isNotificationPreferenceValidationDriftError(error)) {
    return true;
  }

  if (isNotificationPreferenceDelegateDriftError(error)) {
    return true;
  }

  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code !== "P2021" && error.code !== "P2022") {
    return false;
  }

  return hasNotificationPreferenceMarker(
    buildNotificationPreferenceSearchableText(error.message, {
      modelName: error.meta?.modelName,
      table: error.meta?.table,
      column: error.meta?.column,
      cause: error.meta?.cause,
    })
  );
}

function classifySettingsLoadFailure(error: unknown): SettingsLoadFailureClass {
  if (isNotificationPreferenceSchemaDriftError(error)) {
    return "schema_drift";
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
  user: NotificationSettingsUser | null;
  weeklyDigestEnabled: boolean;
  schemaDriftError: Prisma.PrismaClientKnownRequestError | Error | null;
}> {
  try {
    const user = await findUserWithNotificationPreferences(clerkId);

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

    internalUserId = user?.id ?? null;

    if (schemaDriftError) {
      reportSettingsLoadFailure({
        clerkId,
        internalUserId,
        error: schemaDriftError,
        failureClass: "schema_drift",
      });
    }

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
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
  let patchFailureStage: "save" | "auto_opt_in" = "save";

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

    const {
      user,
      weeklyDigestEnabled: currentWeeklyDigestEnabled,
      schemaDriftError,
    } = await loadUserForNotificationSettings(clerkId);

    internalUserId = user?.id ?? null;

    if (!user) {
      return new NextResponse(USER_NOT_FOUND_MESSAGE, { status: 404 });
    }

    if (schemaDriftError) {
      console.warn("notification_settings_patch_schema_drift_fallback", {
        clerkUserRef: hashRef(clerkId),
        userRef: hashRef(internalUserId),
        failureClass: "schema_drift",
      });
    }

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

    const requestedWeeklyDigestEnabled =
      validationResult.data.notificationPreferences?.weekly_digest ??
      currentWeeklyDigestEnabled;

    console.info("notification_settings_save_attempt", {
      userRef: hashNotificationRef(user.id),
      sourceUsed: hasFallbackPhoneUpdate ? "user_input" : "unchanged",
      weeklyDigestEnabled: requestedWeeklyDigestEnabled,
      hasPhoneUpdate: hasFallbackPhoneUpdate,
      hasPreferenceUpdate:
        validationResult.data.notificationPreferences?.weekly_digest !==
        undefined,
    });

    const nextState = await validateNotificationSettingsUpdate(
      {
        user,
        fallbackPhone,
        weeklyDigestEnabled: requestedWeeklyDigestEnabled,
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
          weeklyDigestEnabled: requestedWeeklyDigestEnabled,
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
    let updatedWeeklyDigestEnabled = requestedWeeklyDigestEnabled;

    const updatedUser = await prisma.$transaction(async tx => {
      const notificationPreferenceDelegate = canPersistNotificationPreference({
        schemaDriftError,
        transactionClient: tx,
      })
        ? (
            tx as unknown as {
              notificationPreference: NotificationPreferenceDelegate;
            }
          ).notificationPreference
        : null;

      const shouldAutoOptInFromManualPhone = Boolean(
        hasFallbackPhoneUpdate &&
        nextState.normalizedFallbackPhone &&
        !currentWeeklyDigestEnabled &&
        requestedWeeklyDigestEnabled !== true
      );

      const hasIntentionalOptOut = shouldAutoOptInFromManualPhone
        ? await hasIntentionalWhatsAppOptOut({
            tx,
            userId: user.id,
          })
        : false;

      const targetWeeklyDigestEnabled =
        shouldAutoOptInFromManualPhone && !hasIntentionalOptOut
          ? true
          : requestedWeeklyDigestEnabled;
      const optInChanged =
        currentWeeklyDigestEnabled !== targetWeeklyDigestEnabled;

      updatedWeeklyDigestEnabled = targetWeeklyDigestEnabled;

      if (
        shouldAutoOptInFromManualPhone &&
        !hasIntentionalOptOut &&
        notificationPreferenceDelegate
      ) {
        patchFailureStage = "auto_opt_in";
        const autoOptInResult = await applyWeeklyDigestAutoOptIn({
          tx: {
            ...tx,
            notificationPreference: notificationPreferenceDelegate,
          },
          userId: user.id,
          phoneE164: nextState.normalizedFallbackPhone,
          source: NotificationContactSource.USER_INPUT,
          isAlreadyOptedIn: currentWeeklyDigestEnabled,
          persistPhone: true,
          now,
        });

        if (autoOptInResult.applied) {
          console.info("notification_settings_auto_opt_in_applied", {
            userRef: hashNotificationRef(user.id),
            source: "USER_INPUT",
            reason: "manual_phone_saved",
          });
        }
        patchFailureStage = "save";

        return tx.user.findUnique({
          where: {
            id: user.id,
          },
        });
      }

      if (notificationPreferenceDelegate) {
        await notificationPreferenceDelegate.upsert({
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
      }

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

    const snapshot = await buildNotificationSettingsSnapshot(
      {
        user: updatedUser ?? user,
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
      tags: buildSentryTags(patchFailureStage),
      extra: {
        clerkUserRef: hashRef(clerkId),
        userRef: hashRef(internalUserId),
        errorSummary: getSafeErrorSummary(error),
      },
    });

    console.error("[NOTIFICATION_SETTINGS_PATCH]", {
      clerkUserRef: hashRef(clerkId),
      userRef: hashRef(internalUserId),
      error: getSafeErrorSummary(error),
    });

    return new NextResponse("Internal Error", { status: 500 });
  }
}
