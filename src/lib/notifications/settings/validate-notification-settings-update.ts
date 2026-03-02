import { NotificationContactSource, type User } from "@prisma/client";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import { normalizePhone } from "../phone-resolver/normalize-phone";
import { resolveUserPhone } from "../phone-resolver/resolve-user-phone";

const INVALID_PHONE_MESSAGE = "Digite um celular valido.";
const BLOCKED_OPT_IN_MESSAGE =
  "Voce precisa de um celular valido para ativar notificacoes no WhatsApp.";

export type ValidateNotificationSettingsUpdateResult =
  | {
      success: true;
      normalizedFallbackPhone: string | null;
      nextEffectivePhoneE164: string | null;
      nextEffectivePhoneSource: NotificationContactSource | null;
    }
  | {
      success: false;
      errorMessage: string;
    };

function mapEffectiveSource(
  source: "clerk" | "user_input" | "none"
): NotificationContactSource | null {
  if (source === "clerk") {
    return NotificationContactSource.CLERK;
  }

  if (source === "user_input") {
    return NotificationContactSource.USER_INPUT;
  }

  return null;
}

export async function validateNotificationSettingsUpdate(
  input: {
    user: User;
    fallbackPhone: string | null;
    whatsappOptIn: boolean;
  },
  deps: {
    clerkPhoneSource: ClerkPhoneSourcePort;
  }
): Promise<ValidateNotificationSettingsUpdateResult> {
  const normalizedFallback = normalizePhone(input.fallbackPhone);

  if (normalizedFallback.status === "invalid") {
    return {
      success: false,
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
      whatsappOptIn: input.whatsappOptIn,
    },
    {
      clerkPhoneSource: deps.clerkPhoneSource,
    }
  );

  if (input.whatsappOptIn && !resolution.phoneE164) {
    return {
      success: false,
      errorMessage: BLOCKED_OPT_IN_MESSAGE,
    };
  }

  return {
    success: true,
    normalizedFallbackPhone,
    nextEffectivePhoneE164: resolution.phoneE164,
    nextEffectivePhoneSource: mapEffectiveSource(resolution.source),
  };
}
