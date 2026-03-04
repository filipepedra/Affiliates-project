import type { MetaCloudConfig } from "./meta-cloud-types";
import { createMetaCloudConfigError } from "./delivery-errors";

const DEFAULT_META_API_BASE_URL = "https://graph.facebook.com";
const DEFAULT_META_REQUEST_TIMEOUT_MS = 10_000;

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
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
  const apiBaseUrl = normalizeBaseUrl(
    env.WHATSAPP_META_API_BASE_URL?.trim() || DEFAULT_META_API_BASE_URL
  );
  const apiVersion = env.WHATSAPP_META_API_VERSION?.trim();
  const phoneNumberId = env.WHATSAPP_META_PHONE_NUMBER_ID?.trim();
  const accessToken = env.WHATSAPP_META_ACCESS_TOKEN?.trim();
  const weeklyDigestTemplateName =
    env.WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME?.trim();

  if (
    !apiVersion ||
    !phoneNumberId ||
    !accessToken ||
    !weeklyDigestTemplateName
  ) {
    throw createMetaCloudConfigError();
  }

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
