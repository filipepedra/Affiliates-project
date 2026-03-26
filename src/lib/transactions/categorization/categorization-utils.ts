export type RetryableLLMFailureReason =
  | "llm_retryable_error"
  | "quota_exceeded"
  | "rate_limited"
  | "provider_unavailable"
  | "timeout";

const DEFAULT_MAX_MESSAGE_LENGTH = 240;

export const normalizeRetryableFailureReason = (
  reason?: string
): RetryableLLMFailureReason => {
  const normalizedReason = (reason ?? "").toLowerCase();
  if (normalizedReason === "quota_exceeded") return "quota_exceeded";
  if (normalizedReason === "rate_limited") return "rate_limited";
  if (normalizedReason === "provider_unavailable") {
    return "provider_unavailable";
  }
  if (normalizedReason === "timeout") return "timeout";
  return "llm_retryable_error";
};

export const sanitizeMessageForLogs = (
  value: string | undefined,
  maxLength = DEFAULT_MAX_MESSAGE_LENGTH
): string | undefined => {
  if (!value) {
    return undefined;
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return undefined;
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}...`;
};
