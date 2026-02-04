export const parsePositiveIntEnv = (
  rawValue: string | undefined,
  fallback: number
): number => {
  const parsed = Number.parseInt(rawValue ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};
