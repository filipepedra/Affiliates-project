import { NotificationContactSource, type User } from "@prisma/client";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import { normalizePhone } from "../phone-resolver/normalize-phone";
import { resolveUserPhone } from "../phone-resolver/resolve-user-phone";
import { PHONE_REQUIRED_BLOCKING_MESSAGE } from "./notification-preferences";
import { mapPhoneResolutionSourceToContactSource } from "./shared";

const INVALID_PHONE_MESSAGE = "Digite um celular válido.";

export type ValidateNotificationSettingsUpdateErrorCode =
  | "INVALID_FALLBACK_PHONE"
  | "PHONE_REQUIRED_TO_ENABLE_WEEKLY_DIGEST";

export type ValidateNotificationSettingsUpdateResult =
  | {
      success: true;
      normalizedFallbackPhone: string | null;
      nextEffectivePhoneE164: string | null;
      nextEffectivePhoneSource: NotificationContactSource | null;
    }
  | {
      success: false;
      errorCode: ValidateNotificationSettingsUpdateErrorCode;
      errorMessage: string;
    };

export async function validateNotificationSettingsUpdate(
  input: {
    user: User;
    fallbackPhone: string | null;
    weeklyDigestEnabled: boolean;
  },
  deps: {
    clerkPhoneSource: ClerkPhoneSourcePort;
  }
): Promise<ValidateNotificationSettingsUpdateResult> {
  const normalizedFallback = normalizePhone(input.fallbackPhone);

  if (normalizedFallback.status === "invalid") {
    return {
      success: false,
      errorCode: "INVALID_FALLBACK_PHONE",
      errorMessage: INVALID_PHONE_MESSAGE,
    };
  }

  const normalizedFallbackPhone =
    normalizedFallback.status === "normalized"
      ? normalizedFallback.phoneE164
      : null;

  const resolution = await resolveUserPhone(
    {
      userId: input.user.id,
      clerkUserId: input.user.clerkId,
      fallbackUserPhone: normalizedFallbackPhone,
      whatsappOptIn: input.weeklyDigestEnabled,
    },
    {
      clerkPhoneSource: deps.clerkPhoneSource,
    }
  );

  if (input.weeklyDigestEnabled && !resolution.phoneE164) {
    return {
      success: false,
      errorCode: "PHONE_REQUIRED_TO_ENABLE_WEEKLY_DIGEST",
      errorMessage: PHONE_REQUIRED_BLOCKING_MESSAGE,
    };
  }

  return {
    success: true,
    normalizedFallbackPhone,
    nextEffectivePhoneE164: resolution.phoneE164,
    nextEffectivePhoneSource: mapPhoneResolutionSourceToContactSource(
      resolution.source
    ),
  };
}
