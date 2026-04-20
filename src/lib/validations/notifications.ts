import { z } from "zod";

const INVALID_PHONE_MESSAGE = "Digite um celular valido.";
const INVALID_NOTIFICATIONS_MESSAGE = "Dados invalidos para notificacoes.";

export const nullablePhoneInputSchema = z
  .string({
    required_error: INVALID_PHONE_MESSAGE,
    invalid_type_error: INVALID_PHONE_MESSAGE,
  })
  .max(30, INVALID_PHONE_MESSAGE)
  .nullable();

const notificationPreferencesSchema = z.object({
  weekly_digest: z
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
      data.notificationPreferences?.weekly_digest !== undefined,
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
