import * as Sentry from "@sentry/nextjs";
import { captureServerException } from "@/lib/telemetry/server-exception";

export type SyncSeverity = "fatal" | "non-fatal" | "warning";

type SentryLevel = "error" | "warning" | "info" | "debug";

const SENTRY_LEVEL_BY_SEVERITY: Record<SyncSeverity, SentryLevel> = {
  fatal: "error",
  "non-fatal": "warning",
  warning: "warning",
};

const SENSITIVE_EXTRA_KEY =
  /(accountid|accountdbid|accountkey|creditcardaccountid|consentid|resourceid|transactionid|billid|cpf|cnpj|document|token|secret|authorization|password|number|checkdigit|branchcode|partie|identification|transactionname)/i;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const CPF_PATTERN = /\b\d{11}\b/g;
const CNPJ_PATTERN = /\b\d{14}\b/g;
const LONG_DIGIT_PATTERN = /\b\d{8,}\b/g;
const MAX_SANITIZED_LENGTH = 500;

export function sanitizeSyncTelemetryString(value: string) {
  const sanitized = value
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(CPF_PATTERN, "[REDACTED_CPF]")
    .replace(CNPJ_PATTERN, "[REDACTED_CNPJ]")
    .replace(LONG_DIGIT_PATTERN, "[REDACTED_NUMBER]");
  if (sanitized.length <= MAX_SANITIZED_LENGTH) {
    return sanitized;
  }
  return `${sanitized.slice(0, MAX_SANITIZED_LENGTH)}...[TRUNCATED]`;
}

export function sanitizeSyncTelemetryExtra(
  value: unknown,
  key = "",
  depth = 0
): unknown {
  if (depth > 4) {
    return "[TRUNCATED_DEPTH]";
  }

  if (typeof value === "string") {
    return SENSITIVE_EXTRA_KEY.test(key)
      ? "[REDACTED]"
      : sanitizeSyncTelemetryString(value);
  }

  if (typeof value === "number") {
    return SENSITIVE_EXTRA_KEY.test(key) ? "[REDACTED]" : value;
  }

  if (Array.isArray(value)) {
    return value.map(item => sanitizeSyncTelemetryExtra(item, key, depth + 1));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        sanitizeSyncTelemetryExtra(v, k, depth + 1),
      ])
    );
  }

  return value;
}

function toCapturedError(error: unknown) {
  const errorType =
    (error as { constructor?: { name?: string } } | null)?.constructor?.name ??
    typeof error;
  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error);
  const safeErrorMessage = sanitizeSyncTelemetryString(errorMessage);
  const capturedError = new Error(safeErrorMessage);

  if (error instanceof Error && error.stack) {
    capturedError.stack = sanitizeSyncTelemetryString(error.stack);
  }

  return { capturedError, errorType, safeErrorMessage };
}

export const SyncTelemetry = {
  captureStepError(
    stage: string,
    error: unknown,
    context?: Record<string, unknown>,
    severity: SyncSeverity = "non-fatal"
  ) {
    const { capturedError, errorType, safeErrorMessage } =
      toCapturedError(error);
    const sanitizedContext = sanitizeSyncTelemetryExtra(context ?? {});

    const serializedContext = sanitizedContext as Record<string, unknown>;

    void captureServerException(capturedError, {
      distinctId:
        typeof serializedContext.userId === "string"
          ? serializedContext.userId
          : undefined,
      userId:
        typeof serializedContext.userId === "string"
          ? serializedContext.userId
          : undefined,
      source: "inngest",
      feature: "open-finance-sync",
      functionName: stage,
      jobId:
        typeof serializedContext.jobId === "string"
          ? serializedContext.jobId
          : undefined,
      sentry: {
        level: SENTRY_LEVEL_BY_SEVERITY[severity],
        tags: {
          domain: "sync",
          stage,
          severity,
        },
        extra: {
          ...serializedContext,
          errorType,
          errorMessage: safeErrorMessage,
          timestamp: new Date().toISOString(),
        },
      },
    });
  },

  captureUserError(
    userId: string,
    error: unknown,
    context?: Record<string, unknown>,
    severity: SyncSeverity = "non-fatal"
  ) {
    const stage =
      typeof context?.stage === "string" && context.stage.length > 0
        ? context.stage
        : "user";
    SyncTelemetry.captureStepError(
      stage,
      error,
      {
        ...context,
        userId,
      },
      severity
    );
  },

  setContextTags(context: {
    jobId?: string;
    userId?: string;
    trigger?: string;
    mode?: string;
  }) {
    if (context.jobId) Sentry.setTag("sync.jobId", context.jobId);
    if (context.userId) Sentry.setTag("sync.userId", context.userId);
    if (context.trigger) Sentry.setTag("sync.trigger", context.trigger);
    if (context.mode) Sentry.setTag("sync.mode", context.mode);
  },
};
