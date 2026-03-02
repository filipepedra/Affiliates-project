import type { NotificationSettingsSnapshot } from "@/lib/notifications";

type SerializedNotificationPhone = {
  e164: string | null;
  display: string | null;
};

export type SerializedNotificationSettings = {
  detectedPhone: SerializedNotificationPhone;
  fallbackPhone: SerializedNotificationPhone;
  effectivePhone: SerializedNotificationPhone & {
    source: "CLERK" | "USER_INPUT" | null;
  };
  whatsappOptIn: boolean;
  hasValidPhone: boolean;
  toggleDisabledReason: string | null;
};

function serializePhone(phoneE164: string | null): SerializedNotificationPhone {
  return {
    e164: phoneE164,
    display: phoneE164,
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
    whatsappOptIn: snapshot.whatsappOptIn,
    hasValidPhone: snapshot.hasValidPhone,
    toggleDisabledReason: snapshot.toggleDisabledReason,
  };
}
