export function readCategorizationRetriesExhausted(meta: unknown): boolean {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return false;
  const normalizedMeta = meta as Record<string, unknown>;
  const failureReason = normalizedMeta.categorizationFailureReason;
  if (failureReason === "retries_exhausted") return true;

  // Backward-compatible fallback for legacy records without failure reason.
  const raw = normalizedMeta.categorizationRetriesExhausted;
  if (typeof raw === "boolean") return raw;
  return false;
}

export function readCategorizationTotal(meta: unknown): number | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const raw = (meta as Record<string, unknown>).categorizationTotal;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null;
  return Math.floor(raw);
}
