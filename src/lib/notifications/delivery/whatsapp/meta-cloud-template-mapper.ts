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
import { signWhatsAppWeeklyDigestInteractionToken } from "./interaction-token";

function mapLocaleToProviderLanguage(
  locale: string
): MetaCloudTemplateLanguageCode {
  if (locale === "pt-BR") {
    return "pt_BR";
  }

  throw createMetaCloudLocaleError();
}

export function mapMetaCloudTemplateRequest(params: {
  delivery: {
    userId: string;
    periodKey: string;
    destination: string | null;
  };
  payloads: NotificationPayload[];
  config: Pick<
    MetaCloudConfig,
    "weeklyDigestTemplateName" | "interactionSigningSecret"
  >;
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
    bodyText,
    quickReplyButtons: [
      {
        index: 0,
        text: "Ver análise",
        payload: signWhatsAppWeeklyDigestInteractionToken({
          secret: config.interactionSigningSecret,
          payload: {
            v: 1,
            uid: params.delivery.userId,
            pk: params.delivery.periodKey,
            ak: "open_weekly_digest",
            exp: Date.now() + 1000 * 60 * 60 * 24 * 8,
          },
        }),
      },
    ],
  };
}
