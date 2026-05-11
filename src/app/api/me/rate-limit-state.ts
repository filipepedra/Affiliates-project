const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10;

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

  meRequestMap.set(clerkId, [...timestamps, now]);
  return false;
}
