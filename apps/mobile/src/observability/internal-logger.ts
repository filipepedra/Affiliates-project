type Primitive = string | number | boolean;
type LogFields = Record<string, Primitive | null | undefined>;

function serializeFields(fields?: LogFields): string {
  if (!fields) {
    return "";
  }

  const output: Record<string, Primitive> = {};

  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) {
      continue;
    }

    output[key] = value;
  }

  return Object.keys(output).length > 0 ? ` ${JSON.stringify(output)}` : "";
}

export function logInternal(event: string, fields?: LogFields): void {
  // Runtime logs for operational triage; never include tokens or raw payloads.
  console.info(`[mobile] ${event}${serializeFields(fields)}`);
}

export function logInternalError(event: string, fields?: LogFields): void {
  console.error(`[mobile] ${event}${serializeFields(fields)}`);
}
