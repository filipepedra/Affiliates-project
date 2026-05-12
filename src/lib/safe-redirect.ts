/**
 * Returns `value` only when it is a same-origin relative path
 * (starts with `/` but not `//` or `/\`, which browsers may treat as
 * protocol-relative external URLs). Returns `fallback` otherwise.
 *
 * Use this at any consumer that forwards an arbitrary `redirectUrl`
 * (Clerk `forceRedirectUrl`, `router.push`, etc.) to defend against
 * CWE-601 open-redirect attacks via crafted query strings.
 */
export function sanitizeInternalRedirectPath(
  value: string | null | undefined,
  fallback: string
): string {
  if (!value) return fallback;
  // ASCII control characters (tab/LF/CR/NUL/...) are stripped by WHATWG URL
  // parsers before parsing. Inputs like "/\t/evil" then collapse to "//evil"
  // (protocol-relative → external), bypassing the prefix checks below.
  // eslint-disable-next-line no-control-regex -- detecting these characters is the entire point of this check.
  if (/[\x00-\x1F\x7F]/.test(value)) return fallback;
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//")) return fallback;
  if (value.startsWith("/\\")) return fallback;
  return value;
}
