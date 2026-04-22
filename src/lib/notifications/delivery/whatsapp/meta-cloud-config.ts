import type { MetaCloudConfig } from "./meta-cloud-types";
import { createMetaCloudConfigError } from "./delivery-errors";

const DEFAULT_META_API_BASE_URL = "https://graph.facebook.com";
const DEFAULT_META_REQUEST_TIMEOUT_MS = 10_000;

export type MetaCloudConfigSafeDiagnostics = {
  missingKeys: string[];
  invalidKeys: string[];
  usedDefaultBaseUrl: boolean;
  baseUrlFormat: "valid" | "invalid";
};

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function isValidApiBaseUrl(rawBaseUrl: string): boolean {
  const normalizedBaseUrl = normalizeBaseUrl(rawBaseUrl);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedBaseUrl);
  } catch {
    return false;
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isFacebookHost =
    hostname === "facebook.com" || hostname.endsWith(".facebook.com");
  const hasUnsafeCredentials = Boolean(
    parsedUrl.username || parsedUrl.password
  );
  const hasUnexpectedPath =
    parsedUrl.pathname !== "" && parsedUrl.pathname !== "/";

  return !(
    parsedUrl.protocol !== "https:" ||
    !isFacebookHost ||
    hasUnsafeCredentials ||
    hasUnexpectedPath
  );
}

function parseAndValidateApiBaseUrl(rawBaseUrl: string): string {
  if (!isValidApiBaseUrl(rawBaseUrl)) {
    throw createMetaCloudConfigError();
  }

  return normalizeBaseUrl(rawBaseUrl);
}

function isValidApiVersion(rawValue: string | undefined): boolean {
  const value = rawValue?.trim();
  return Boolean(value && /^v\d+\.\d+$/.test(value));
}

function parseAndValidateApiVersion(rawValue: string | undefined): string {
  if (!isValidApiVersion(rawValue)) {
    throw createMetaCloudConfigError();
  }

  return rawValue!.trim();
}

function isValidPhoneNumberId(rawValue: string | undefined): boolean {
  const value = rawValue?.trim();
  return Boolean(value && /^\d+$/.test(value));
}

function parseAndValidatePhoneNumberId(rawValue: string | undefined): string {
  if (!isValidPhoneNumberId(rawValue)) {
    throw createMetaCloudConfigError();
  }

  return rawValue!.trim();
}

function parseRequestTimeoutMs(rawValue?: string): number {
  const parsedValue = Number.parseInt(rawValue ?? "", 10);
  if (Number.isFinite(parsedValue) && parsedValue > 0) {
    return parsedValue;
  }

  return DEFAULT_META_REQUEST_TIMEOUT_MS;
}

export function readMetaCloudConfig(
  env: NodeJS.ProcessEnv = process.env
): MetaCloudConfig {
  const diagnostics = getMetaCloudConfigSafeDiagnostics(env);
  if (
    diagnostics.missingKeys.length > 0 ||
    diagnostics.invalidKeys.length > 0
  ) {
    throw createMetaCloudConfigError();
  }

  const apiBaseUrl = parseAndValidateApiBaseUrl(
    env.WHATSAPP_META_API_BASE_URL?.trim() || DEFAULT_META_API_BASE_URL
  );
  const apiVersion = parseAndValidateApiVersion(env.WHATSAPP_META_API_VERSION);
  const phoneNumberId = parseAndValidatePhoneNumberId(
    env.WHATSAPP_META_PHONE_NUMBER_ID
  );
  const accessToken = env.WHATSAPP_META_ACCESS_TOKEN?.trim();
  const weeklyDigestTemplateName =
    env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME?.trim();

  return {
    apiBaseUrl,
    apiVersion,
    phoneNumberId,
    accessToken,
    weeklyDigestTemplateName,
    requestTimeoutMs: parseRequestTimeoutMs(
      env.WHATSAPP_META_REQUEST_TIMEOUT_MS
    ),
  };
}

export function getMetaCloudConfigSafeDiagnostics(
  env: NodeJS.ProcessEnv = process.env
): MetaCloudConfigSafeDiagnostics {
  const missingKeys: string[] = [];
  const invalidKeys: string[] = [];
  const rawBaseUrl = env.WHATSAPP_META_API_BASE_URL?.trim();
  const usedDefaultBaseUrl = !rawBaseUrl;
  const resolvedBaseUrl = rawBaseUrl || DEFAULT_META_API_BASE_URL;
  const baseUrlFormat = isValidApiBaseUrl(resolvedBaseUrl)
    ? "valid"
    : "invalid";

  if (baseUrlFormat === "invalid") {
    invalidKeys.push("WHATSAPP_META_API_BASE_URL");
  }

  if (!env.WHATSAPP_META_API_VERSION?.trim()) {
    missingKeys.push("WHATSAPP_META_API_VERSION");
  } else if (!isValidApiVersion(env.WHATSAPP_META_API_VERSION)) {
    invalidKeys.push("WHATSAPP_META_API_VERSION");
  }

  if (!env.WHATSAPP_META_PHONE_NUMBER_ID?.trim()) {
    missingKeys.push("WHATSAPP_META_PHONE_NUMBER_ID");
  } else if (!isValidPhoneNumberId(env.WHATSAPP_META_PHONE_NUMBER_ID)) {
    invalidKeys.push("WHATSAPP_META_PHONE_NUMBER_ID");
  }

  if (!env.WHATSAPP_META_ACCESS_TOKEN?.trim()) {
    missingKeys.push("WHATSAPP_META_ACCESS_TOKEN");
  }

  if (!env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME?.trim()) {
    missingKeys.push("WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME");
  }

  return {
    missingKeys,
    invalidKeys,
    usedDefaultBaseUrl,
    baseUrlFormat,
  };
}
