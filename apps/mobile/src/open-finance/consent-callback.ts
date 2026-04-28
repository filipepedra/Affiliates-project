import AsyncStorage from "@react-native-async-storage/async-storage";

export type OpenFinanceConsentOutcome =
  | "success"
  | "cancelled"
  | "invalid_state"
  | "expired_state"
  | "timeout"
  | "provider_error";

export type ParsedConsentCallbackDeepLink = {
  isConsentCallback: boolean;
  route: string;
  outcome: OpenFinanceConsentOutcome;
  consentId?: string;
  state?: string;
  callbackKey?: string;
  callbackKeyHash?: string;
  resumeUrl?: string;
};

const CONSENT_CALLBACK_ROUTE = "open-finance-callback";
const CONSENT_DEDUPE_STORAGE_KEY = "open_finance_consent_resume_keys_v1";
const CONSENT_DEDUPE_TTL_MS = 1000 * 60 * 60 * 24;

type StoredKeyMap = Record<string, number>;

function toAsciiLower(value: string): string {
  return value.trim().toLowerCase();
}

function getDeepLinkRoute(url: URL): string {
  const host = url.host.trim();
  if (host) {
    return host.toLowerCase();
  }

  return url.pathname.replace(/^\/+/, "").toLowerCase();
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

  if (normalizedConsentId && normalizedState) {
    return `${normalizedConsentId}:${normalizedState}`;
  }

  // Standard OIDC FAPI callbacks (Itaú, BTG) do not include consentId — only
  // state is guaranteed. Use state alone with a prefix to avoid collisions.
  if (normalizedState) {
    return `state:${normalizedState}`;
  }

  return undefined;
}

export function normalizeOutcome(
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
    normalized === "denied"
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

function normalizeOutcomeFromParams(params: URLSearchParams) {
  const explicit =
    params.get("outcome") ??
    params.get("status") ??
    params.get("result") ??
    params.get("error") ??
    params.get("error_code") ??
    params.get("errorCode") ??
    undefined;

  if (explicit) {
    return normalizeOutcome(explicit);
  }

  if (params.get("code")) {
    return "success";
  }

  return "provider_error";
}

function sanitizeResumeUrl(
  rawResumeUrl: string | null,
  runtimeWebAppUrl: string
): string | undefined {
  if (!rawResumeUrl) {
    return undefined;
  }

  try {
    const parsedResumeUrl = new URL(rawResumeUrl);
    const parsedRuntimeUrl = new URL(runtimeWebAppUrl);
    const isHttps = parsedResumeUrl.protocol === "https:";
    const sameOrigin = parsedResumeUrl.origin === parsedRuntimeUrl.origin;

    if (!isHttps || !sameOrigin) {
      return undefined;
    }

    return parsedResumeUrl.toString();
  } catch {
    return undefined;
  }
}

export function parseConsentCallbackDeepLink(
  incomingUrl: string,
  runtimeWebAppUrl: string
): ParsedConsentCallbackDeepLink {
  try {
    const parsedUrl = new URL(incomingUrl);
    const route = getDeepLinkRoute(parsedUrl);
    const isConsentCallback = route === CONSENT_CALLBACK_ROUTE;

    if (!isConsentCallback) {
      return {
        isConsentCallback: false,
        route,
        outcome: "provider_error",
      };
    }

    const consentId =
      parsedUrl.searchParams.get("consentId") ??
      parsedUrl.searchParams.get("consent_id") ??
      undefined;
    const state = parsedUrl.searchParams.get("state") ?? undefined;
    const callbackKey = buildCallbackKey(consentId, state);
    const callbackKeyHash = callbackKey
      ? hashCallbackKey(callbackKey)
      : undefined;
    const outcome = normalizeOutcomeFromParams(parsedUrl.searchParams);
    const resumeUrl = sanitizeResumeUrl(
      parsedUrl.searchParams.get("resumeUrl") ??
        parsedUrl.searchParams.get("callbackUrl"),
      runtimeWebAppUrl
    );

    return {
      isConsentCallback: true,
      route,
      outcome,
      consentId: consentId?.trim() || undefined,
      state: state?.trim() || undefined,
      callbackKey,
      callbackKeyHash,
      resumeUrl,
    };
  } catch {
    return {
      isConsentCallback: false,
      route: "invalid-url",
      outcome: "provider_error",
    };
  }
}

async function readStoredKeys(): Promise<StoredKeyMap> {
  try {
    const raw = await AsyncStorage.getItem(CONSENT_DEDUPE_STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") {
      return {};
    }

    const entries = Object.entries(parsed as Record<string, unknown>);
    const safeEntries: StoredKeyMap = {};

    for (const [key, value] of entries) {
      if (typeof value === "number" && Number.isFinite(value)) {
        safeEntries[key] = value;
      }
    }

    return safeEntries;
  } catch {
    return {};
  }
}

function pruneExpiredKeys(
  keyMap: StoredKeyMap,
  nowMs: number,
  ttlMs: number
): StoredKeyMap {
  const next: StoredKeyMap = {};

  for (const [key, recordedAt] of Object.entries(keyMap)) {
    if (nowMs - recordedAt <= ttlMs) {
      next[key] = recordedAt;
    }
  }

  return next;
}

export async function checkAndMarkProcessedCallbackKey(params: {
  callbackKeyHash: string;
  nowMs?: number;
  ttlMs?: number;
}): Promise<{ isDuplicate: boolean; entryCount: number }> {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? CONSENT_DEDUPE_TTL_MS;
  const current = await readStoredKeys();
  const pruned = pruneExpiredKeys(current, nowMs, ttlMs);

  if (typeof pruned[params.callbackKeyHash] === "number") {
    await AsyncStorage.setItem(
      CONSENT_DEDUPE_STORAGE_KEY,
      JSON.stringify(pruned)
    );
    return {
      isDuplicate: true,
      entryCount: Object.keys(pruned).length,
    };
  }

  const next = {
    ...pruned,
    [params.callbackKeyHash]: nowMs,
  };

  await AsyncStorage.setItem(CONSENT_DEDUPE_STORAGE_KEY, JSON.stringify(next));

  return {
    isDuplicate: false,
    entryCount: Object.keys(next).length,
  };
}
