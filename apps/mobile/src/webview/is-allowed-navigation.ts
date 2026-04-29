import { isLocalhostUrl, resolveWebAppUrl } from "../config/runtime-policy";

function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const profile of ["preview", "production"] as const) {
    const url = resolveWebAppUrl(profile);
    if (!isLocalhostUrl(url)) {
      try {
        origins.add(new URL(url).origin);
      } catch {
        // skip invalid configured URLs
      }
    }
  }
  return origins;
}

const ALLOWED_ORIGINS = buildAllowedOrigins();

export type NavigationDecision = {
  allowed: boolean;
  reason: "allowed" | "disallowed_origin" | "invalid_url";
};

export function isAllowedNavigation(url: string): NavigationDecision {
  try {
    const parsed = new URL(url);
    if (__DEV__ && isLocalhostUrl(url)) {
      return { allowed: true, reason: "allowed" };
    }
    const allowed = ALLOWED_ORIGINS.has(parsed.origin);
    return { allowed, reason: allowed ? "allowed" : "disallowed_origin" };
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
}
