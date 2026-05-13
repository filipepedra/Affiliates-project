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

// Clerk redirects through its frontend API origin during session handshakes;
// allow it in the WebView so the bridge initialization is not blocked.
function resolveClerkFrontendApiOrigin(): string | null {
  const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!key) return null;
  const parts = key.split("_");
  if (parts.length < 3) return null;
  try {
    // atob is a global in React Native (≥0.64) and Node 16+
    const decoded = atob(parts[2]).replace(/\$$/, "");
    if (!decoded.includes(".")) return null;
    return `https://${decoded}`;
  } catch {
    return null;
  }
}

function resolveDevWebAppOrigin(): string | null {
  try {
    return new URL(resolveWebAppUrl("development")).origin;
  } catch {
    return null;
  }
}

const ALLOWED_ORIGINS = buildAllowedOrigins();

export type NavigationDecision = {
  allowed: boolean;
  reason: "allowed" | "disallowed_origin" | "invalid_url";
};

type NavigationContext = {
  isTopFrame?: boolean;
  mainDocumentUrl?: string;
};

function isAboutBlankUrl(parsed: URL): boolean {
  return parsed.protocol === "about:" && parsed.pathname === "blank";
}

export function isAllowedNavigation(
  url: string,
  context: NavigationContext = {}
): NavigationDecision {
  try {
    const parsed = new URL(url);
    if (isAboutBlankUrl(parsed)) {
      if (context.isTopFrame === false && context.mainDocumentUrl) {
        const mainDocumentDecision = isAllowedNavigation(
          context.mainDocumentUrl
        );
        if (mainDocumentDecision.allowed) {
          return { allowed: true, reason: "allowed" };
        }
      }
      return { allowed: false, reason: "disallowed_origin" };
    }
    if (
      __DEV__ &&
      (isLocalhostUrl(url) || parsed.origin === resolveDevWebAppOrigin())
    ) {
      return { allowed: true, reason: "allowed" };
    }
    const clerkOrigin = resolveClerkFrontendApiOrigin();
    if (clerkOrigin && parsed.origin === clerkOrigin) {
      return { allowed: true, reason: "allowed" };
    }
    const allowed = ALLOWED_ORIGINS.has(parsed.origin);
    return { allowed, reason: allowed ? "allowed" : "disallowed_origin" };
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
}
