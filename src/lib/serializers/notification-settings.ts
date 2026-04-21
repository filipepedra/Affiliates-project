import type { NotificationSettingsSnapshot } from "@/lib/notifications";
import type { SupportedNotificationKind } from "@/lib/notifications/settings/notification-preferences";
import { formatPhoneE164ForDisplay } from "@/lib/phone-format";

type SerializedNotificationPhone = {
  e164: string | null;
  display: string | null;
};

type SerializedNotificationPreference = {
  kind: SupportedNotificationKind;
  channel: "WHATSAPP";
  enabled: boolean;
  blocked: boolean;
  blockingReasons: string[];
  blockingMessage: string | null;
};

export type SerializedNotificationSettings = {
  detectedPhone: SerializedNotificationPhone;
  fallbackPhone: SerializedNotificationPhone;
  effectivePhone: SerializedNotificationPhone & {
    source: "CLERK" | "USER_INPUT" | null;
  };
  hasValidPhone: boolean;
  channelReadiness: {
    whatsapp: {
      channel: "WHATSAPP";
      ready: boolean;
      statusLabel: string;
      blockingReasons: string[];
    };
  };
  notificationPreferences: Record<
    SupportedNotificationKind,
    SerializedNotificationPreference
  >;
};

function serializePhone(phoneE164: string | null): SerializedNotificationPhone {
  return {
    e164: phoneE164,
    display: formatPhoneE164ForDisplay(phoneE164),
  };
}

export function serializeNotificationSettings(
  snapshot: NotificationSettingsSnapshot
): SerializedNotificationSettings {
  return {
    detectedPhone: serializePhone(snapshot.detectedPhoneE164),
    fallbackPhone: serializePhone(snapshot.fallbackPhoneE164),
    effectivePhone: {
      ...serializePhone(snapshot.effectivePhoneE164),
      source: snapshot.effectivePhoneSource,
    },
    hasValidPhone: snapshot.hasValidPhone,
    channelReadiness: snapshot.channelReadiness,
    notificationPreferences: snapshot.notificationPreferences,
  };
}
