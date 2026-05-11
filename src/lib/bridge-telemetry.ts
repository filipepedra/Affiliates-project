// This salt is intentionally public (NEXT_PUBLIC_) — it is an obfuscation aid,
// not a cryptographic secret. The hash it produces is a privacy convenience to
// avoid logging raw Clerk IDs in Sentry breadcrumbs; it does NOT provide
// anonymization guarantees. The Sentry project's data-scrubbing rules are the
// primary PII defense. Configure scrubbing for fields: expectedClerkIdHash,
// resolvedClerkIdHash (Settings → Security → Data Scrubbing in Sentry).
const SALT =
  process.env.NEXT_PUBLIC_BRIDGE_HASH_OBFUSCATION_SALT ?? "obfuscation-default";

// Lazily initialized — avoids module-level failures in environments where
// TextEncoder / crypto.subtle are not yet available at import time.
let cachedKey: Promise<CryptoKey> | null = null;

function getKey(): Promise<CryptoKey> {
  if (!cachedKey) {
    const enc = new TextEncoder();
    cachedKey = crypto.subtle.importKey(
      "raw",
      enc.encode(SALT),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
  }
  return cachedKey;
}

export async function hmacForTelemetry(
  value?: string | null
): Promise<string> {
  const input = value?.trim();
  if (!input) {
    return "none";
  }

  try {
    const enc = new TextEncoder();
    const key = await getKey();
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode(input));
    return (
      "h_" +
      Array.from(new Uint8Array(sig))
        .slice(0, 4)
        .map(b => b.toString(16).padStart(2, "0"))
        .join("")
    );
  } catch {
    return "hash_unavailable";
  }
}
