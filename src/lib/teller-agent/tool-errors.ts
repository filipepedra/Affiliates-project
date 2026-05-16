export function isTellerAgentToolErrorMessage(value: unknown): value is string {
  return typeof value === "string" && /^(não|nao) consegui\b/i.test(value);
}
