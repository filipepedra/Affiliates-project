import type { MetaCloudConfig } from "./meta-cloud-types";
import { createMetaCloudConfigError } from "./delivery-errors";

const DEFAULT_META_API_BASE_URL = "https://graph.facebook.com";
const DEFAULT_META_REQUEST_TIMEOUT_MS = 10_000;

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function parseAndValidateApiBaseUrl(rawBaseUrl: string): string {
  const normalizedBaseUrl = normalizeBaseUrl(rawBaseUrl);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedBaseUrl);
  } catch {
    throw createMetaCloudConfigError();
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isFacebookHost =
    hostname === "facebook.com" || hostname.endsWith(".facebook.com");
  const hasUnsafeCredentials = Boolean(
    parsedUrl.username || parsedUrl.password
  );
  const hasUnexpectedPath =
    parsedUrl.pathname !== "" && parsedUrl.pathname !== "/";

  if (
    parsedUrl.protocol !== "https:" ||
    !isFacebookHost ||
    hasUnsafeCredentials ||
    hasUnexpectedPath
  ) {
    throw createMetaCloudConfigError();
  }

  return normalizedBaseUrl;
}

function parseAndValidateApiVersion(rawValue: string | undefined): string {
  const value = rawValue?.trim();
  if (!value || !/^v\d+\.\d+$/.test(value)) {
    throw createMetaCloudConfigError();
  }

  return value;
}

function parseAndValidatePhoneNumberId(rawValue: string | undefined): string {
  const value = rawValue?.trim();
  if (!value || !/^\d+$/.test(value)) {
    throw createMetaCloudConfigError();
  }

  return value;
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
  const interactionSigningSecret =
    env.WHATSAPP_INTERACTION_SIGNING_SECRET?.trim();

  if (!accessToken || !weeklyDigestTemplateName || !interactionSigningSecret) {
    throw createMetaCloudConfigError();
  }

  return {
    apiBaseUrl,
    apiVersion,
    phoneNumberId,
    accessToken,
    weeklyDigestTemplateName,
    interactionSigningSecret,
    requestTimeoutMs: parseRequestTimeoutMs(
      env.WHATSAPP_META_REQUEST_TIMEOUT_MS
    ),
  };
}
