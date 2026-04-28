import {
  getMetaCloudConfigSafeDiagnostics,
  readMetaCloudConfig,
} from "./meta-cloud-config";
import { isValidWabaId } from "./meta-webhook-config-diagnostics";

type JsonObject = Record<string, unknown>;

export type MetaWebhookSubscriptionReadinessReason =
  | "subscription_messages_active"
  | "configuration_missing"
  | "subscription_missing"
  | "messages_field_missing"
  | "graph_api_error"
  | "network_error"
  | "malformed_response";

export type MetaWebhookSubscriptionReadiness = {
  ready: boolean;
  reasonCode: MetaWebhookSubscriptionReadinessReason;
  httpStatus?: number;
  subscribedAppCount?: number;
  messagesSubscribedAppCount?: number;
  graphTraceId?: string | null;
};

type CheckMetaWebhookSubscriptionReadinessOptions = {
  env?: NodeJS.ProcessEnv;
  fetchImplementation?: typeof fetch;
  disableCache?: boolean;
};

type CachedReadinessEntry = {
  value: MetaWebhookSubscriptionReadiness;
  fetchedAtMs: number;
};

const DEFAULT_READINESS_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedReadiness: CachedReadinessEntry | null = null;

function toObject(value: unknown): JsonObject | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as JsonObject;
}

function parseGraphTraceId(body: unknown): string | null {
  const objectBody = toObject(body);
  if (!objectBody) {
    return null;
  }

  const nestedError = toObject(objectBody.error);
  const traceId = nestedError?.fbtrace_id;
  return typeof traceId === "string" && traceId.trim() ? traceId.trim() : null;
}

async function parseJsonSafely(response: Response): Promise<unknown | null> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function extractSubscribedFields(app: unknown): string[] {
  const appObject = toObject(app);
  if (!appObject) {
    return [];
  }

  const subscribedFields = appObject.subscribed_fields;
  if (!Array.isArray(subscribedFields)) {
    return [];
  }

  return subscribedFields
    .filter((field): field is string => typeof field === "string")
    .map(field => field.trim().toLowerCase())
    .filter(Boolean);
}

export async function checkMetaWebhookSubscriptionReadiness(
  options: CheckMetaWebhookSubscriptionReadinessOptions = {}
): Promise<MetaWebhookSubscriptionReadiness> {
  const env = options.env ?? process.env;
  const diagnostics = getMetaCloudConfigSafeDiagnostics(env);

  if (
    diagnostics.missingKeys.length > 0 ||
    diagnostics.invalidKeys.length > 0
  ) {
    return {
      ready: false,
      reasonCode: "configuration_missing",
    };
  }

  const wabaId = env.WHATSAPP_META_WABA_ID?.trim();
  if (!isValidWabaId(wabaId)) {
    return {
      ready: false,
      reasonCode: "configuration_missing",
    };
  }

  const config = readMetaCloudConfig(env);
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const endpoint = `${config.apiBaseUrl}/${config.apiVersion}/${wabaId}/subscribed_apps`;
  const cacheTtlMs = Number.parseInt(
    env.WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS ?? "",
    10
  );
  const resolvedCacheTtlMs =
    Number.isFinite(cacheTtlMs) && cacheTtlMs > 0
      ? cacheTtlMs
      : DEFAULT_READINESS_CACHE_TTL_MS;
  const nowMs = Date.now();
  const cacheEnabled = !options.disableCache && resolvedCacheTtlMs > 0;

  if (
    cacheEnabled &&
    cachedReadiness &&
    nowMs - cachedReadiness.fetchedAtMs <= resolvedCacheTtlMs
  ) {
    return cachedReadiness.value;
  }

  let response: Response;
  try {
    response = await fetchImplementation(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
      },
      signal: AbortSignal.timeout(config.requestTimeoutMs),
    });
  } catch {
    return {
      ready: false,
      reasonCode: "network_error",
    };
  }

  const responseBody = await parseJsonSafely(response);
  const graphTraceId = parseGraphTraceId(responseBody);

  if (!response.ok) {
    const result: MetaWebhookSubscriptionReadiness = {
      ready: false,
      reasonCode: "graph_api_error",
      httpStatus: response.status,
      graphTraceId,
    };
    if (cacheEnabled && response.status < 500) {
      cachedReadiness = {
        value: result,
        fetchedAtMs: nowMs,
      };
    }
    return result;
  }

  const responseObject = toObject(responseBody);
  const data = responseObject?.data;
  if (!Array.isArray(data)) {
    const result: MetaWebhookSubscriptionReadiness = {
      ready: false,
      reasonCode: "malformed_response",
      graphTraceId,
    };
    if (cacheEnabled) {
      cachedReadiness = {
        value: result,
        fetchedAtMs: nowMs,
      };
    }
    return result;
  }

  if (data.length === 0) {
    const result: MetaWebhookSubscriptionReadiness = {
      ready: false,
      reasonCode: "subscription_missing",
      subscribedAppCount: 0,
      messagesSubscribedAppCount: 0,
      graphTraceId,
    };
    if (cacheEnabled) {
      cachedReadiness = {
        value: result,
        fetchedAtMs: nowMs,
      };
    }
    return result;
  }

  const messagesSubscribedAppCount = data.filter(app =>
    extractSubscribedFields(app).includes("messages")
  ).length;

  if (messagesSubscribedAppCount === 0) {
    const result: MetaWebhookSubscriptionReadiness = {
      ready: false,
      reasonCode: "messages_field_missing",
      subscribedAppCount: data.length,
      messagesSubscribedAppCount: 0,
      graphTraceId,
    };
    if (cacheEnabled) {
      cachedReadiness = {
        value: result,
        fetchedAtMs: nowMs,
      };
    }
    return result;
  }

  const result: MetaWebhookSubscriptionReadiness = {
    ready: true,
    reasonCode: "subscription_messages_active",
    subscribedAppCount: data.length,
    messagesSubscribedAppCount,
    graphTraceId,
  };
  if (cacheEnabled) {
    cachedReadiness = {
      value: result,
      fetchedAtMs: nowMs,
    };
  }
  return result;
}
