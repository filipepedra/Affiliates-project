const SALT = process.env.EXPO_PUBLIC_BRIDGE_HASH_SALT ?? "default";

export async function hmacForTelemetry(
  value?: string | null
): Promise<string> {
  const input = value?.trim();
  if (!input) {
    return "none";
  }

  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(SALT),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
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
