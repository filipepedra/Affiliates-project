import { NotificationContactSource, type User } from "@prisma/client";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import { normalizePhone } from "../phone-resolver/normalize-phone";
import { resolveUserPhone } from "../phone-resolver/resolve-user-phone";
import {
  MISSING_VALID_PHONE_BLOCK_REASON,
  PHONE_REQUIRED_BLOCKING_MESSAGE,
  READINESS_STATUS_MISSING_PHONE,
  READINESS_STATUS_READY,
  WEEKLY_DIGEST_NOTIFICATION_KIND,
  type SupportedNotificationKind,
} from "./notification-preferences";
import { mapPhoneResolutionSourceToContactSource } from "./shared";

export type NotificationPreferenceSnapshot = {
  kind: SupportedNotificationKind;
  channel: "WHATSAPP";
  enabled: boolean;
  blocked: boolean;
  blockingReasons: string[];
  blockingMessage: string | null;
};

export type NotificationChannelReadinessSnapshot = {
  channel: "WHATSAPP";
  ready: boolean;
  statusLabel: string;
  blockingReasons: string[];
};

export type NotificationSettingsSnapshot = {
  detectedPhoneE164: string | null;
  fallbackPhoneE164: string | null;
  effectivePhoneE164: string | null;
  effectivePhoneSource: NotificationContactSource | null;
  hasValidPhone: boolean;
  channelReadiness: {
    whatsapp: NotificationChannelReadinessSnapshot;
  };
  notificationPreferences: Record<
    SupportedNotificationKind,
    NotificationPreferenceSnapshot
  >;
};

function resolvePersistedFallbackPhone(user: User): string | null {
  if (user.phoneSource !== NotificationContactSource.USER_INPUT) {
    return null;
  }

  const normalized = normalizePhone(user.phone);

  return normalized.status === "normalized" ? normalized.phoneE164 : null;
}

function resolveDetectedPhone(
  candidates: Awaited<ReturnType<ClerkPhoneSourcePort["getPhoneCandidates"]>>
): string | null {
  for (const candidate of candidates.candidates) {
    const normalized = normalizePhone(candidate.rawPhone);

    if (normalized.status === "normalized") {
      return normalized.phoneE164;
    }
  }

  return null;
}

export async function buildNotificationSettingsSnapshot(
  input: {
    user: User;
    weeklyDigestEnabled: boolean;
  },
  deps: {
    clerkPhoneSource: ClerkPhoneSourcePort;
  }
): Promise<NotificationSettingsSnapshot> {
  const fallbackPhoneE164 = resolvePersistedFallbackPhone(input.user);
  const clerkCandidates = await deps.clerkPhoneSource.getPhoneCandidates({
    clerkUserId: input.user.clerkId,
  });
  const detectedPhoneE164 = resolveDetectedPhone(clerkCandidates);

  const resolution = await resolveUserPhone(
    {
      userId: input.user.id,
      clerkUserId: input.user.clerkId,
      fallbackUserPhone: fallbackPhoneE164,
      whatsappOptIn: input.weeklyDigestEnabled,
    },
    {
      clerkPhoneSource: {
        getPhoneCandidates: async () => clerkCandidates,
      },
    }
  );

  const hasValidPhone = Boolean(resolution.phoneE164);
  const blockingReasons = hasValidPhone
    ? []
    : [MISSING_VALID_PHONE_BLOCK_REASON];

  return {
    detectedPhoneE164,
    fallbackPhoneE164,
    effectivePhoneE164: resolution.phoneE164,
    effectivePhoneSource: mapPhoneResolutionSourceToContactSource(
      resolution.source
    ),
    hasValidPhone,
    channelReadiness: {
      whatsapp: {
        channel: "WHATSAPP",
        ready: hasValidPhone,
        statusLabel: hasValidPhone
          ? READINESS_STATUS_READY
          : READINESS_STATUS_MISSING_PHONE,
        blockingReasons,
      },
    },
    notificationPreferences: {
      [WEEKLY_DIGEST_NOTIFICATION_KIND]: {
        kind: WEEKLY_DIGEST_NOTIFICATION_KIND,
        channel: "WHATSAPP",
        enabled: input.weeklyDigestEnabled,
        blocked: input.weeklyDigestEnabled && !hasValidPhone,
        blockingReasons: input.weeklyDigestEnabled ? blockingReasons : [],
        blockingMessage:
          input.weeklyDigestEnabled && !hasValidPhone
            ? PHONE_REQUIRED_BLOCKING_MESSAGE
            : null,
      },
    },
  };
}
