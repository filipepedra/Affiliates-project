export type OpenFinanceConsentOutcome =
  | "success"
  | "cancelled"
  | "invalid_state"
  | "expired_state"
  | "timeout"
  | "provider_error";

function toAsciiLower(value: string): string {
  return value.trim().toLowerCase();
}

export function buildCallbackKey(
  consentId?: string,
  state?: string
): string | undefined {
  const normalizedConsentId = consentId?.trim();
  const normalizedState = state?.trim();

  // Prefer the composite key when both are available — strongest dedupe guarantee.
  if (normalizedConsentId && normalizedState) {
    return `${normalizedConsentId}:${normalizedState}`;
  }

  // Standard OIDC FAPI callbacks (Itaú, BTG) do not include consentId — only
  // state is guaranteed. Use state alone so the deep-link flow can still
  // construct a valid dedupe key. The "state:" prefix avoids collisions with
  // composite keys from other code paths.
  if (normalizedState) {
    return `state:${normalizedState}`;
  }

  return undefined;
}

export function hashCallbackKey(key: string): string {
  let hash = 2166136261;

  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash +=
      (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }

  return `cf_${(hash >>> 0).toString(16)}`;
}

export function normalizeConsentOutcome(
  rawOutcome?: string
): OpenFinanceConsentOutcome {
  const normalized = toAsciiLower(rawOutcome ?? "");

  if (
    normalized === "success" ||
    normalized === "authorized" ||
    normalized === "authorised" ||
    normalized === "ok"
  ) {
    return "success";
  }

  if (
    normalized === "cancelled" ||
    normalized === "canceled" ||
    normalized === "cancel" ||
    normalized === "user_cancelled" ||
    normalized === "denied" ||
    normalized === "access_denied"
  ) {
    return "cancelled";
  }

  if (
    normalized === "invalid_state" ||
    normalized === "state_invalid" ||
    normalized === "invalidstate"
  ) {
    return "invalid_state";
  }

  if (
    normalized === "expired_state" ||
    normalized === "state_expired" ||
    normalized === "expiredstate"
  ) {
    return "expired_state";
  }

  if (
    normalized === "timeout" ||
    normalized === "timed_out" ||
    normalized === "request_timeout"
  ) {
    return "timeout";
  }

  return "provider_error";
}
