import * as Sentry from "@sentry/nextjs";
import { PostHog } from "posthog-node";

let cachedPosthogClient: PostHog | null = null;

type SentryLevel = "error" | "warning" | "info" | "debug";
type SentryContext = {
  level?: SentryLevel;
  tags?: Record<string, string | number | boolean>;
  extra?: Record<string, unknown>;
};

export type ServerExceptionSource =
  | "api-route"
  | "server-component"
  | "server-action"
  | "inngest";

export type ServerExceptionContext = {
  distinctId?: string;
  source: ServerExceptionSource;
  feature: string;
  route?: string;
  functionName?: string;
  userId?: string;
  jobId?: string;
  syncRunId?: string;
  sentry?: SentryContext;
};

type PostHogPrimitive = string | number | boolean | null;

const SENSITIVE_POSTHOG_KEY =
  /(token|secret|authorization|password|cookie|cpf|cnpj|document|payload|body|description|transactionname|stack)/i;
const MAX_POSTHOG_STRING_LENGTH = 500;

// NOTE: This is a Node.js client, so you can use it for sending events from the server side to PostHog.
// WARNING: NEXT_PUBLIC_POSTHOG_KEY is acceptable here because it's a public key designed for PostHog client/server usage.
// For production, consider using a separate server-only PostHog key if available from PostHog.
export default function PostHogClient() {
  if (cachedPosthogClient) {
    return cachedPosthogClient;
  }

  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) {
    console.warn(
      "[PostHogClient] NEXT_PUBLIC_POSTHOG_KEY not configured. PostHog events will not be sent."
    );
    cachedPosthogClient = new PostHog("noop", {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.posthog.com",
      flushAt: 1,
      flushInterval: 0,
    });
    return cachedPosthogClient;
  }

  cachedPosthogClient = new PostHog(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
  });
  return cachedPosthogClient;
}

function compactRecord<T>(
  record: Record<string, T | undefined>
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined)
  ) as Record<string, T>;
}

function isPostHogErrorTrackingEnabled() {
  return (
    process.env.POSTHOG_ERROR_TRACKING_ENABLED === "true" &&
    typeof process.env.NEXT_PUBLIC_POSTHOG_KEY === "string" &&
    process.env.NEXT_PUBLIC_POSTHOG_KEY.trim().length > 0
  );
}

function truncatePostHogString(value: string) {
  if (value.length <= MAX_POSTHOG_STRING_LENGTH) {
    return value;
  }

  return `${value.slice(0, MAX_POSTHOG_STRING_LENGTH)}...[TRUNCATED]`;
}

function sanitizePostHogValue(
  key: string,
  value: unknown
): PostHogPrimitive | PostHogPrimitive[] | undefined {
  if (value === null) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "string") {
    if (SENSITIVE_POSTHOG_KEY.test(key)) {
      return undefined;
    }

    return truncatePostHogString(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    if (SENSITIVE_POSTHOG_KEY.test(key)) {
      return undefined;
    }

    return value;
  }

  if (Array.isArray(value)) {
    const sanitized = value
      .map(item => sanitizePostHogValue(key, item))
      .filter((item): item is PostHogPrimitive => item !== undefined)
      .flatMap(item => (Array.isArray(item) ? item : [item]));

    return sanitized.length > 0 ? sanitized : undefined;
  }

  return undefined;
}

function sanitizePostHogProperties(
  ...records: Array<Record<string, unknown> | undefined>
) {
  return records.reduce<Record<string, PostHogPrimitive | PostHogPrimitive[]>>(
    (accumulator, record) => {
      if (!record) {
        return accumulator;
      }

      Object.entries(record).forEach(([key, value]) => {
        const sanitizedValue = sanitizePostHogValue(key, value);
        if (sanitizedValue !== undefined) {
          accumulator[key] = sanitizedValue;
        }
      });

      return accumulator;
    },
    {}
  );
}

function resolveServerExceptionDistinctId(context: ServerExceptionContext) {
  const explicitDistinctId = context.distinctId?.trim();
  if (explicitDistinctId) {
    return explicitDistinctId;
  }

  const userId = context.userId?.trim();
  if (userId) {
    return userId;
  }

  if (context.source === "inngest") {
    const functionName = context.functionName?.trim() || context.feature;
    return `inngest:${functionName}`;
  }

  return `system:${context.feature}`;
}

export function captureServerAnalyticsEvent(params: {
  event: string;
  properties?: Record<string, unknown>;
  distinctId?: string;
}): void {
  try {
    PostHogClient().capture({
      distinctId: params.distinctId ?? "notifications-weekly-digest-server",
      event: params.event,
      properties: params.properties,
    });
  } catch (error) {
    console.warn("[PostHogClient] capture_failed", {
      event: params.event,
      errorClass: error instanceof Error ? error.name : "unknown_error",
    });
  }
}

export function capturePostHogException(
  error: unknown,
  context: ServerExceptionContext
) {
  if (!isPostHogErrorTrackingEnabled()) {
    return;
  }

  const distinctId = resolveServerExceptionDistinctId(context);
  const properties = sanitizePostHogProperties(
    {
      source: context.source,
      feature: context.feature,
      route: context.route,
      functionName: context.functionName,
      userId: context.userId,
      jobId: context.jobId,
      syncRunId: context.syncRunId,
    },
    context.sentry?.tags,
    context.sentry?.extra
  );

  try {
    PostHogClient().captureException(error, distinctId, properties);
  } catch (captureError) {
    console.warn("[PostHogClient] capture_exception_failed", {
      distinctId,
      feature: context.feature,
      errorClass:
        captureError instanceof Error ? captureError.name : "unknown_error",
    });
  }
}

export function captureServerException(
  error: unknown,
  context: ServerExceptionContext
) {
  const distinctId = resolveServerExceptionDistinctId(context);

  Sentry.captureException(error, {
    level: context.sentry?.level,
    tags: compactRecord({
      feature: context.feature,
      source: context.source,
      route: context.route,
      function_name: context.functionName,
      ...context.sentry?.tags,
    }),
    extra: compactRecord({
      distinctId,
      userId: context.userId,
      jobId: context.jobId,
      syncRunId: context.syncRunId,
      ...context.sentry?.extra,
    }),
  });

  capturePostHogException(error, {
    ...context,
    distinctId,
  });
}
