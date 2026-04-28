export type OpenFinanceConsentOutcome =
  | "success"
  | "cancelled"
  | "invalid_state"
  | "expired_state"
  | "timeout"
  | "provider_error";

export type NormalizedConsentCallback = {
  outcome: OpenFinanceConsentOutcome;
  consentId?: string;
  state?: string;
  callbackKey?: string;
  callbackKeyHash?: string;
};

const CALLBACK_DEDUPE_STORAGE_KEY = "open_finance_callback_processed_keys_v1";
const CALLBACK_DEDUPE_TTL_MS = 1000 * 60 * 60 * 24;

function toAsciiLower(value: string): string {
  return value.trim().toLowerCase();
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

/**
 * Extracts callback URLSearchParams by merging query string and URL fragment.
 * All Open Finance Brasil banks use response_mode=fragment (FAPI mandate), so
 * the authorization code arrives in window.location.hash. Query string params
 * take precedence on key conflicts (e.g. state set by a proxy), while
 * hash-only keys (code, id_token) are added unconditionally. This handles the
 * case where a bank or proxy appends non-auth query params (e.g. ui_locales)
 * to the redirect_uri alongside a fragment-encoded authorization response.
 */
export function extractCallbackSearchParams(location: {
  search: string;
  hash: string;
}): URLSearchParams {
  const params = new URLSearchParams(location.search);
  if (location.hash.startsWith("#")) {
    new URLSearchParams(location.hash.slice(1)).forEach((value, key) => {
      if (!params.has(key)) params.set(key, value);
    });
  }
  return params;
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

function resolveOutcomeFromParams(
  searchParams: URLSearchParams
): OpenFinanceConsentOutcome {
  // code present means success regardless of other params (e.g. empty error=
  // that some banks/Celcoin include by default in successful FAPI responses).
  if (searchParams.get("code")?.trim()) {
    return "success";
  }

  const explicitValue =
    searchParams.get("outcome")?.trim() ||
    searchParams.get("status")?.trim() ||
    searchParams.get("result")?.trim() ||
    searchParams.get("error")?.trim() ||
    searchParams.get("error_code")?.trim() ||
    searchParams.get("errorCode")?.trim() ||
    undefined;

  if (explicitValue) {
    return normalizeConsentOutcome(explicitValue);
  }

  return "provider_error";
}

export function normalizeConsentCallback(
  searchParams: URLSearchParams
): NormalizedConsentCallback {
  const consentId =
    searchParams.get("consentId") ??
    searchParams.get("consent_id") ??
    undefined;
  const state = searchParams.get("state") ?? undefined;
  const callbackKey = buildCallbackKey(consentId, state);

  return {
    outcome: resolveOutcomeFromParams(searchParams),
    consentId: consentId?.trim() || undefined,
    state: state?.trim() || undefined,
    callbackKey,
    callbackKeyHash: callbackKey ? hashCallbackKey(callbackKey) : undefined,
  };
}

export function shouldAttemptMobileDeepLink(params: {
  isResumeFlow: boolean;
  userAgent: string;
}): boolean {
  if (params.isResumeFlow) {
    return false;
  }

  return /(iphone|ipad|ipod|android)/i.test(params.userAgent);
}

export function buildMobileResumeUrl(params: {
  currentCallbackUrl: string;
  outcome: OpenFinanceConsentOutcome;
}): string {
  const parsed = new URL(params.currentCallbackUrl);
  // Clear fragment (FAPI banks) and sensitive query params (legacy query-string
  // banks) so neither the authorization code nor the id_token leaks into the
  // mobile deep-link resume URL.
  parsed.hash = "";
  parsed.searchParams.delete("code");
  parsed.searchParams.delete("error");
  parsed.searchParams.delete("error_description");
  parsed.searchParams.delete("errorDescription");
  parsed.searchParams.set("mobile_callback_resume", "1");
  parsed.searchParams.set("outcome", params.outcome);
  return parsed.toString();
}

export function buildMobileConsentDeepLink(params: {
  callback: NormalizedConsentCallback;
  resumeUrl: string;
}): string {
  const query = new URLSearchParams();
  query.set("outcome", params.callback.outcome);
  query.set("resumeUrl", params.resumeUrl);
  if (params.callback.consentId) {
    query.set("consentId", params.callback.consentId);
  }
  if (params.callback.state) {
    query.set("state", params.callback.state);
  }
  return `teller://open-finance-callback?${query.toString()}`;
}

type DedupeMap = Record<string, number>;

function readStoredMap(): DedupeMap {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(CALLBACK_DEDUPE_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    const output: DedupeMap = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (typeof value === "number" && Number.isFinite(value)) {
        output[key] = value;
      }
    }
    return output;
  } catch {
    return {};
  }
}

function writeStoredMap(value: DedupeMap): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(
    CALLBACK_DEDUPE_STORAGE_KEY,
    JSON.stringify(value)
  );
}

function pruneExpiredEntries(
  current: DedupeMap,
  nowMs: number,
  ttlMs: number
): DedupeMap {
  const output: DedupeMap = {};
  for (const [key, createdAt] of Object.entries(current)) {
    if (nowMs - createdAt <= ttlMs) {
      output[key] = createdAt;
    }
  }
  return output;
}

export function checkAndMarkWebCallbackProcessed(params: {
  callbackKeyHash?: string;
  nowMs?: number;
  ttlMs?: number;
}): { isDuplicate: boolean; size: number } {
  if (!params.callbackKeyHash) {
    return {
      isDuplicate: false,
      size: 0,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? CALLBACK_DEDUPE_TTL_MS;
  const current = readStoredMap();
  const pruned = pruneExpiredEntries(current, nowMs, ttlMs);

  if (typeof pruned[params.callbackKeyHash] === "number") {
    writeStoredMap(pruned);
    return {
      isDuplicate: true,
      size: Object.keys(pruned).length,
    };
  }

  const next = {
    ...pruned,
    [params.callbackKeyHash]: nowMs,
  };
  writeStoredMap(next);
  return {
    isDuplicate: false,
    size: Object.keys(next).length,
  };
}

export async function attemptMobileDeepLink(params: {
  deepLinkUrl: string;
  fallbackTimeoutMs?: number;
}): Promise<boolean> {
  const fallbackTimeoutMs = params.fallbackTimeoutMs ?? 1200;

  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  try {
    const parsed = new URL(params.deepLinkUrl);
    if (parsed.protocol !== "teller:") {
      return false;
    }
  } catch {
    return false;
  }

  return await new Promise(resolve => {
    let settled = false;
    const timeoutHandle = setTimeout(() => {
      settle(document.visibilityState === "hidden");
    }, fallbackTimeoutMs);

    const settle = (value: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutHandle);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      resolve(value);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        settle(true);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    try {
      window.location.assign(params.deepLinkUrl);
    } catch {
      settle(false);
      return;
    }
  });
}
