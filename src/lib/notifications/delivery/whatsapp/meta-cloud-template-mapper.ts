import type { NotificationPayload } from "../../contracts";
import {
  createMetaCloudLocaleError,
  createMetaCloudPayloadCountError,
} from "./delivery-errors";
import type {
  MetaCloudConfig,
  MetaCloudTemplateLanguageCode,
  MetaCloudTemplateMapping,
} from "./meta-cloud-types";

const TEMPLATE_PARAMETER_MAX_LENGTH = 1024;

function mapLocaleToProviderLanguage(
  locale: string
): MetaCloudTemplateLanguageCode {
  if (locale === "pt-BR") {
    return "pt_BR";
  }

  throw createMetaCloudLocaleError();
}

function sanitizeTemplateParameterText(raw: string): string {
  const sanitized = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (sanitized.length <= TEMPLATE_PARAMETER_MAX_LENGTH) {
    return sanitized;
  }

  return sanitized.slice(0, TEMPLATE_PARAMETER_MAX_LENGTH);
}

function requiresBodyParameter(templateName: string): boolean {
  // weekly_digest_v3 uses a static body approved in Meta; only the quick-reply payload is dynamic.
  return templateName.trim().toLowerCase() !== "weekly_digest_v3";
}

export function mapMetaCloudTemplateRequest(params: {
  delivery: {
    destination: string | null;
  };
  payloads: NotificationPayload[];
  config: Pick<MetaCloudConfig, "weeklyDigestTemplateName">;
}): MetaCloudTemplateMapping {
  const { payloads, config } = params;

  if (payloads.length !== 1) {
    throw createMetaCloudPayloadCountError();
  }

  const payload = payloads[0];
  if (!payload) {
    throw createMetaCloudPayloadCountError();
  }

  const highlightLines = payload.content.highlights.map(
    highlight => `- ${highlight.text}`
  );
  const bodyText = [
    payload.content.title,
    payload.content.summary,
    highlightLines.length > 0 ? highlightLines.join("\n") : undefined,
  ]
    .filter((section): section is string => Boolean(section))
    .join("\n\n");

  return {
    providerTemplateName: config.weeklyDigestTemplateName,
    providerLanguage: mapLocaleToProviderLanguage(payload.content.locale),
    bodyText: requiresBodyParameter(config.weeklyDigestTemplateName)
      ? sanitizeTemplateParameterText(bodyText)
      : null,
    quickReplyPayload: payload.content.cta?.actionKey ?? null,
  };
}
