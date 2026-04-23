const WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS = 60_000;
const weeklyAnalysisUserCooldownMap = new Map<string, number>();

export function isWeeklyAnalysisRateLimited(userId: string): boolean {
  const now = Date.now();

  for (const [trackedUserId, lastRequestAt] of weeklyAnalysisUserCooldownMap) {
    if (now - lastRequestAt >= WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS) {
      weeklyAnalysisUserCooldownMap.delete(trackedUserId);
    }
  }

  const lastRequestAt = weeklyAnalysisUserCooldownMap.get(userId);
  if (
    typeof lastRequestAt === "number" &&
    now - lastRequestAt < WEEKLY_ANALYSIS_RATE_LIMIT_WINDOW_MS
  ) {
    return true;
  }

  weeklyAnalysisUserCooldownMap.set(userId, now);
  return false;
}

export function resetWeeklyAnalysisRateLimitStateForTests() {
  weeklyAnalysisUserCooldownMap.clear();
}
