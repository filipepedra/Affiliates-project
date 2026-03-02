import { z } from "zod";

const INVALID_PHONE_MESSAGE = "Digite um celular valido.";
const INVALID_OPT_IN_MESSAGE =
  "Informe se deseja receber notificacoes no WhatsApp.";

export const nullablePhoneInputSchema = z
  .string({
    required_error: INVALID_PHONE_MESSAGE,
    invalid_type_error: INVALID_PHONE_MESSAGE,
  })
  .max(30, INVALID_PHONE_MESSAGE)
  .nullable();

export const updateNotificationSettingsSchema = z.object({
  fallbackPhone: nullablePhoneInputSchema,
  whatsappOptIn: z.boolean({
    required_error: INVALID_OPT_IN_MESSAGE,
    invalid_type_error: INVALID_OPT_IN_MESSAGE,
  }),
});

export function normalizeNullablePhoneInput(
  value: string | null
): string | null {
  if (value === null) {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}
