import { MOBILE_COPY } from "../ui/copy";

export type AppProfile = "development" | "preview" | "production";

export type RuntimeConfigSuccess = {
  ok: true;
  profile: AppProfile;
  webAppUrl: string;
  sanitizedHost: string;
  isReleaseBuild: boolean;
  localhostAllowed: boolean;
};

export type RuntimeConfigFailureReason =
  | "missing_webapp_url"
  | "invalid_webapp_url"
  | "localhost_not_allowed";

export type RuntimeConfigFailure = {
  ok: false;
  profile: AppProfile;
  reason: RuntimeConfigFailureReason;
  userMessage: string;
  logMessage: string;
  sanitizedHost: string;
};

export type RuntimeConfig = RuntimeConfigSuccess | RuntimeConfigFailure;

const URL_BY_PROFILE: Record<AppProfile, string> = {
  development: "http://localhost:3000",
  preview: "https://staging.useteller.com.br",
  production: "https://app.useteller.com.br",
};

export function resolveAppProfile(rawProfile: string | undefined): AppProfile {
  if (rawProfile === "preview") {
    return "preview";
  }

  if (rawProfile === "production") {
    return "production";
  }

  return "development";
}

export function isReleaseBuild(profile: AppProfile): boolean {
  return profile !== "development";
}

export function isLocalhostAllowed(
  profile: AppProfile,
  isDev: boolean
): boolean {
  if (!isReleaseBuild(profile)) {
    return true;
  }

  return isDev;
}

export function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    if (parsed.hostname === "localhost") {
      return true;
    }

    return (
      parsed.hostname === "127.0.0.1" || parsed.hostname.endsWith(".local")
    );
  } catch {
    return false;
  }
}

function sanitizeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

function resolveUrlFromEnv(profile: AppProfile): string {
  const fromProfileVar =
    profile === "development"
      ? process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT
      : profile === "preview"
        ? process.env.EXPO_PUBLIC_WEBAPP_URL_PREVIEW
        : process.env.EXPO_PUBLIC_WEBAPP_URL_PRODUCTION;

  return (
    fromProfileVar?.trim() ||
    process.env.EXPO_PUBLIC_WEBAPP_URL?.trim() ||
    URL_BY_PROFILE[profile]
  );
}

export function resolveWebAppUrl(profile: AppProfile): string {
  return resolveUrlFromEnv(profile);
}

export function createRuntimeConfig(): RuntimeConfig {
  const profile = resolveAppProfile(process.env.EXPO_PUBLIC_APP_PROFILE);
  const webAppUrl = resolveWebAppUrl(profile);

  if (!webAppUrl) {
    return {
      ok: false,
      profile,
      reason: "missing_webapp_url",
      userMessage: MOBILE_COPY.errors.runtimeMissingConfig,
      logMessage: "Missing web app URL for selected profile.",
      sanitizedHost: "missing",
    };
  }

  try {
    const parsed = new URL(webAppUrl);
    const localhostAllowed = isLocalhostAllowed(profile, __DEV__);

    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.host
    ) {
      return {
        ok: false,
        profile,
        reason: "invalid_webapp_url",
        userMessage: MOBILE_COPY.errors.runtimeInvalidConfig,
        logMessage: `Invalid web app URL protocol/host for profile ${profile}.`,
        sanitizedHost: "invalid-url",
      };
    }

    if (isLocalhostUrl(webAppUrl) && !localhostAllowed) {
      return {
        ok: false,
        profile,
        reason: "localhost_not_allowed",
        userMessage: MOBILE_COPY.errors.runtimeLocalhostBlocked,
        logMessage: `Localhost URL blocked for profile ${profile}.`,
        sanitizedHost: sanitizeHost(webAppUrl),
      };
    }

    return {
      ok: true,
      profile,
      webAppUrl,
      sanitizedHost: sanitizeHost(webAppUrl),
      isReleaseBuild: isReleaseBuild(profile),
      localhostAllowed,
    };
  } catch {
    return {
      ok: false,
      profile,
      reason: "invalid_webapp_url",
      userMessage: MOBILE_COPY.errors.runtimeInvalidConfig,
      logMessage: `Failed to parse web app URL for profile ${profile}.`,
      sanitizedHost: "invalid-url",
    };
  }
}
