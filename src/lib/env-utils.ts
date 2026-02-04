export const parsePositiveIntEnv = (
  rawValue: string | undefined,
  fallback: number
): number => {
  const normalized = (rawValue ?? "").trim();
  if (!normalized || !/^\d+$/.test(normalized)) {
    return fallback;
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};
