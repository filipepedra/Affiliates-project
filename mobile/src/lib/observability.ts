import * as Sentry from "@sentry/react-native";
import { logRuntimeEvent } from "./runtime-logger";

type CaptureExceptionOptions = {
  scope:
    | "bootstrap"
    | "webview_mount"
    | "webview_load"
    | "webview_unrecoverable";
  reason: string;
  extra?: Record<string, unknown>;
};

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN ?? "";
const SENSITIVE_KEY_PATTERN =
  /(token|secret|authorization|password|cookie|email|phone|ticket|jwt|session)/i;

let sentryInitialized = false;

function sanitizeExtra(
  extra?: Record<string, unknown>
): Record<string, string | number | boolean> {
  if (!extra) return {};

  const output: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(extra)) {
    if (typeof value === "undefined" || SENSITIVE_KEY_PATTERN.test(key))
      continue;
    if (typeof value === "boolean" || typeof value === "number") {
      output[key] = value;
      continue;
    }
    output[key] = String(value).slice(0, 180);
  }

  return output;
}

export function initMobileObservability(): void {
  if (sentryInitialized || !sentryDsn) {
    return;
  }

  Sentry.init({
    dsn: sentryDsn,
    tracesSampleRate: 0,
    enableAutoPerformanceTracing: false,
    sendDefaultPii: false,
  });

  sentryInitialized = true;
  logRuntimeEvent("observability.sentry_initialized");
}

export function captureMobileException(
  error: unknown,
  options: CaptureExceptionOptions
): void {
  const normalizedError =
    error instanceof Error
      ? error
      : new Error(String(error ?? "unknown_error"));
  const extra = sanitizeExtra(options.extra);

  logRuntimeEvent("observability.exception", {
    scope: options.scope,
    reason: options.reason,
    ...extra,
  });

  if (!sentryInitialized) {
    return;
  }

  Sentry.withScope(scope => {
    scope.setTag("mobile_scope", options.scope);
    scope.setContext("mobile_context", extra);
    Sentry.captureException(normalizedError);
  });
}
