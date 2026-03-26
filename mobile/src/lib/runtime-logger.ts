const SENSITIVE_KEY_PATTERN =
  /(token|secret|authorization|password|cookie|email|phone|ticket|jwt|session)/i;

const MAX_STRING_LENGTH = 180;

function truncateValue(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) {
    return value;
  }
  return `${value.slice(0, MAX_STRING_LENGTH)}...`;
}

function sanitizeUrlToHost(rawValue: string): string {
  try {
    return new URL(rawValue).host;
  } catch {
    return truncateValue(rawValue);
  }
}

function sanitizeContextValue(
  key: string,
  value: unknown
): string | number | boolean {
  if (typeof value === "boolean" || typeof value === "number") {
    return value;
  }

  if (typeof value !== "string") {
    return JSON.stringify(value);
  }

  if (key.toLowerCase().includes("url")) {
    return sanitizeUrlToHost(value);
  }

  return truncateValue(value);
}

function sanitizeContext(
  context?: Record<string, unknown>
): Record<string, string | number | boolean> {
  if (!context) {
    return {};
  }

  const sanitizedEntries: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY_PATTERN.test(key) || typeof value === "undefined") {
      continue;
    }
    sanitizedEntries[key] = sanitizeContextValue(key, value);
  }

  return sanitizedEntries;
}

export function logRuntimeEvent(
  event: string,
  context?: Record<string, unknown>
): void {
  console.info(`[mobile-shell] ${event}`, sanitizeContext(context));
}
