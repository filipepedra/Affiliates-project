const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10;

// Best-effort soft limit: this Map is process-local and resets on cold starts.
// In a multi-instance/serverless deployment (Vercel) the effective limit is
// MAX_REQUESTS × instance_count. Clerk's session validation in requireUser is
// the authoritative abuse gate; this limiter provides an additional signal.
const meRequestMap = new Map<string, number[]>();

export function isMeRateLimited(clerkId: string): boolean {
  const now = Date.now();
  const timestamps = (meRequestMap.get(clerkId) ?? []).filter(
    t => now - t < WINDOW_MS
  );

  if (timestamps.length >= MAX_REQUESTS) {
    meRequestMap.set(clerkId, timestamps);
    return true;
  }

  if (timestamps.length === 0) {
    meRequestMap.delete(clerkId);
  }

  meRequestMap.set(clerkId, [...timestamps, now]);
  return false;
}
