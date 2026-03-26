export type BuildProfile = "development" | "preview" | "production";

export type RuntimePolicy = {
  profile: BuildProfile;
  webAppUrl: string;
  sanitizedHost: string;
  isReleaseBuild: boolean;
  isLocalhostAllowed: boolean;
};

type ResolveRuntimePolicyOptions = {
  env?: Record<string, string | undefined>;
  isDev?: boolean;
};

const LOCALHOST_FALLBACK_URL = "http://localhost:3000";
const PROFILE_ENV_KEY = "EXPO_PUBLIC_EAS_BUILD_PROFILE";
const PROFILE_URL_KEY: Record<BuildProfile, string> = {
  development: "EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT",
  preview: "EXPO_PUBLIC_WEBAPP_URL_PREVIEW",
  production: "EXPO_PUBLIC_WEBAPP_URL_PRODUCTION",
};

export class RuntimePolicyError extends Error {
  readonly code: "INVALID_URL" | "MISSING_URL" | "LOCALHOST_BLOCKED";

  constructor(
    code: "INVALID_URL" | "MISSING_URL" | "LOCALHOST_BLOCKED",
    message: string
  ) {
    super(message);
    this.code = code;
    this.name = "RuntimePolicyError";
  }
}

function normalizeProfile(
  profileValue: string | undefined,
  isDev: boolean
): BuildProfile {
  if (!profileValue) {
    return isDev ? "development" : "production";
  }

  switch (profileValue.toLowerCase()) {
    case "development":
      return "development";
    case "preview":
      return "preview";
    case "production":
      return "production";
    default:
      return isDev ? "development" : "production";
  }
}

export function resolveBuildProfile(
  env: Record<string, string | undefined>,
  isDev: boolean
): BuildProfile {
  return normalizeProfile(
    env[PROFILE_ENV_KEY] ?? env.EAS_BUILD_PROFILE ?? env.APP_VARIANT,
    isDev
  );
}

function isPrivateIpv4(hostname: string): boolean {
  if (/^10\./.test(hostname)) return true;
  if (/^192\.168\./.test(hostname)) return true;
  const match = hostname.match(/^172\.(\d+)\./);
  if (!match) return false;
  const secondOctet = Number(match[1]);
  return secondOctet >= 16 && secondOctet <= 31;
}

export function isLocalNetworkHost(hostname: string): boolean {
  const normalizedHost = hostname.toLowerCase();
  return (
    normalizedHost === "localhost" ||
    normalizedHost === "127.0.0.1" ||
    normalizedHost === "::1" ||
    normalizedHost.endsWith(".local") ||
    isPrivateIpv4(normalizedHost)
  );
}

export function isReleaseBuild(profile: BuildProfile, isDev: boolean): boolean {
  return !isDev && profile !== "development";
}

export function isLocalhostAllowed(
  profile: BuildProfile,
  isDev: boolean
): boolean {
  return profile === "development" || isDev;
}

function parseAndValidateUrl(rawUrl: string): URL {
  try {
    return new URL(rawUrl);
  } catch {
    throw new RuntimePolicyError(
      "INVALID_URL",
      "The configured web app URL is invalid."
    );
  }
}

export function sanitizeUrlHost(rawUrl: string): string {
  return parseAndValidateUrl(rawUrl).host;
}

export function resolveWebAppUrl(
  profile: BuildProfile,
  env: Record<string, string | undefined>,
  isDev: boolean
): string {
  const configuredUrl =
    env[PROFILE_URL_KEY[profile]] ??
    env.EXPO_PUBLIC_WEBAPP_URL ??
    env.EXPO_PUBLIC_WEB_BASE_URL ??
    (profile === "development" ? LOCALHOST_FALLBACK_URL : undefined);

  if (!configuredUrl) {
    throw new RuntimePolicyError(
      "MISSING_URL",
      "Missing EXPO_PUBLIC_WEBAPP_URL for this build profile."
    );
  }

  const parsedUrl = parseAndValidateUrl(configuredUrl);

  if (
    isLocalNetworkHost(parsedUrl.hostname) &&
    !isLocalhostAllowed(profile, isDev)
  ) {
    throw new RuntimePolicyError(
      "LOCALHOST_BLOCKED",
      "Localhost/private network URLs are blocked outside development builds."
    );
  }

  return parsedUrl.toString();
}

export function resolveRuntimePolicy(
  options: ResolveRuntimePolicyOptions = {}
): RuntimePolicy {
  const env = options.env ?? process.env;
  const isDev = options.isDev ?? __DEV__;
  const profile = resolveBuildProfile(env, isDev);
  const webAppUrl = resolveWebAppUrl(profile, env, isDev);

  return {
    profile,
    webAppUrl,
    sanitizedHost: sanitizeUrlHost(webAppUrl),
    isReleaseBuild: isReleaseBuild(profile, isDev),
    isLocalhostAllowed: isLocalhostAllowed(profile, isDev),
  };
}
