export const WEEKLY_DIGEST_NOTIFICATION_KIND = "weekly_digest" as const;

export const SUPPORTED_NOTIFICATION_KINDS = [
  WEEKLY_DIGEST_NOTIFICATION_KIND,
] as const;

export type SupportedNotificationKind =
  (typeof SUPPORTED_NOTIFICATION_KINDS)[number];

export const MISSING_VALID_PHONE_BLOCK_REASON = "missing_valid_phone" as const;

export const PHONE_REQUIRED_BLOCKING_MESSAGE =
  "Voce precisa de um celular valido para ativar.";

export const READINESS_STATUS_READY = "pronto para ativar";
export const READINESS_STATUS_MISSING_PHONE = "falta celular valido";
