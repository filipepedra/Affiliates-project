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
// This trusts the configured publishable key as app-owned configuration, but
// still validates that the decoded segment is a bare hostname before building
// an origin from it.
function resolveClerkFrontendApiOrigin(): string | null {
  const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!key) return null;
  const parts = key.split("_");
  if (parts.length < 3) return null;
  try {
    // atob is a global in React Native (≥0.64) and Node 16+
    const decoded = atob(parts[2]).replace(/\$$/, "").toLowerCase();
    if (!decoded.includes(".")) return null;
    const parsed = new URL(`https://${decoded}`);
    if (parsed.hostname !== decoded || parsed.pathname !== "/") return null;
    return parsed.origin;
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
  return (
    parsed.protocol === "about:" &&
    parsed.pathname.toLowerCase() === "blank" &&
    parsed.search === "" &&
    parsed.hash === ""
  );
}

function isAllowedOrigin(parsed: URL, rawUrl: string): boolean {
  if (
    __DEV__ &&
    (isLocalhostUrl(rawUrl) || parsed.origin === resolveDevWebAppOrigin())
  ) {
    return true;
  }
  const clerkOrigin = resolveClerkFrontendApiOrigin();
  if (clerkOrigin && parsed.origin === clerkOrigin) {
    return true;
  }
  return ALLOWED_ORIGINS.has(parsed.origin);
}

export function isAllowedNavigation(
  url: string,
  context: NavigationContext = {}
): NavigationDecision {
  try {
    const parsed = new URL(url);
    if (isAboutBlankUrl(parsed)) {
      // Fail closed when WebView omits isTopFrame: only explicit subframes may
      // inherit trust from an already-allowed main document.
      if (context.isTopFrame === false && context.mainDocumentUrl) {
        try {
          const mainDocument = new URL(context.mainDocumentUrl);
          if (isAllowedOrigin(mainDocument, context.mainDocumentUrl)) {
            return { allowed: true, reason: "allowed" };
          }
        } catch {
          return { allowed: false, reason: "invalid_url" };
        }
      }
      return { allowed: false, reason: "disallowed_origin" };
    }
    const allowed = isAllowedOrigin(parsed, url);
    return { allowed, reason: allowed ? "allowed" : "disallowed_origin" };
  } catch {
    return { allowed: false, reason: "invalid_url" };
  }
}
