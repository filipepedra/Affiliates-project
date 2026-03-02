import { NotificationContactSource, type User } from "@prisma/client";
import type { ClerkPhoneSourcePort } from "@/lib/notifications/ports";
import { normalizePhone } from "../phone-resolver/normalize-phone";
import { resolveUserPhone } from "../phone-resolver/resolve-user-phone";

const DISABLED_TOGGLE_REASON =
  "Adicione um celular valido para receber notificacoes no WhatsApp.";

export type NotificationSettingsSnapshot = {
  detectedPhoneE164: string | null;
  fallbackPhoneE164: string | null;
  effectivePhoneE164: string | null;
  effectivePhoneSource: NotificationContactSource | null;
  whatsappOptIn: boolean;
  hasValidPhone: boolean;
  toggleDisabledReason: string | null;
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

export async function buildNotificationSettingsSnapshot(
  user: User,
  deps: {
    clerkPhoneSource: ClerkPhoneSourcePort;
  }
): Promise<NotificationSettingsSnapshot> {
  const fallbackPhoneE164 = resolvePersistedFallbackPhone(user);
  const clerkCandidates = await deps.clerkPhoneSource.getPhoneCandidates({
    clerkUserId: user.clerkId,
  });
  const detectedPhoneE164 = resolveDetectedPhone(clerkCandidates);

  const resolution = await resolveUserPhone(
    {
      userId: user.id,
      clerkUserId: user.clerkId,
      fallbackUserPhone: fallbackPhoneE164,
      whatsappOptIn: user.whatsappOptIn,
    },
    {
      clerkPhoneSource: {
        getPhoneCandidates: async () => clerkCandidates,
      },
    }
  );

  const hasValidPhone = Boolean(resolution.phoneE164);

  return {
    detectedPhoneE164,
    fallbackPhoneE164,
    effectivePhoneE164: resolution.phoneE164,
    effectivePhoneSource: mapEffectiveSource(resolution.source),
    whatsappOptIn: user.whatsappOptIn,
    hasValidPhone,
    toggleDisabledReason: hasValidPhone ? null : DISABLED_TOGGLE_REASON,
  };
}
