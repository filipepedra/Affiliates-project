import { z } from "zod";
import { WEEKLY_DIGEST_NOTIFICATION_KIND } from "@/lib/notifications/settings/notification-preferences";

const INVALID_PHONE_MESSAGE = "Digite um celular válido.";
const INVALID_NOTIFICATIONS_MESSAGE = "Dados inválidos para notificações.";
export const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;

export const nullablePhoneInputSchema = z
  .string({
    required_error: INVALID_PHONE_MESSAGE,
    invalid_type_error: INVALID_PHONE_MESSAGE,
  })
  .trim()
  .regex(E164_PHONE_REGEX, INVALID_PHONE_MESSAGE)
  .nullable();

const notificationPreferencesSchema = z.object({
  [WEEKLY_DIGEST_NOTIFICATION_KIND]: z
    .boolean({
      invalid_type_error: INVALID_NOTIFICATIONS_MESSAGE,
    })
    .optional(),
});

export const updateNotificationSettingsSchema = z
  .object({
    fallbackPhone: nullablePhoneInputSchema.optional(),
    notificationPreferences: notificationPreferencesSchema.optional(),
  })
  .refine(
    data =>
      data.fallbackPhone !== undefined ||
      data.notificationPreferences?.[WEEKLY_DIGEST_NOTIFICATION_KIND] !==
        undefined,
    {
      message: INVALID_NOTIFICATIONS_MESSAGE,
    }
  );

export function normalizeNullablePhoneInput(
  value: string | null
): string | null {
  if (value === null) {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}
