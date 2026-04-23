import type { NotificationDeliverySenderPort } from "../../ports";
import { readMetaCloudConfig } from "./meta-cloud-config";
import {
  META_CLOUD_PROVIDER,
  createMetaCloudHttpError,
  createMetaCloudMissingDestinationError,
  createMetaCloudMalformedSuccessError,
  createMetaCloudNetworkError,
  extractMetaCloudProviderMessageId,
  extractMetaCloudTraceId,
} from "./delivery-errors";
import { mapMetaCloudTemplateRequest } from "./meta-cloud-template-mapper";
import type {
  MetaCloudConfig,
  MetaCloudErrorResponse,
  MetaCloudSendRequest,
  MetaCloudSuccessResponse,
  MetaCloudTemplateComponent,
} from "./meta-cloud-types";

type MetaCloudDeliveryAdapterOptions = {
  config?: MetaCloudConfig;
  fetchImplementation?: typeof fetch;
};

function buildMessagesEndpoint(config: MetaCloudConfig): string {
  return `${config.apiBaseUrl}/${config.apiVersion}/${config.phoneNumberId}/messages`;
}

function buildRequestBody(params: {
  delivery: {
    dedupeKey: string;
    destination: string | null;
  };
  template: {
    providerTemplateName: string;
    providerLanguage: MetaCloudSendRequest["template"]["language"]["code"];
    bodyText?: string | null;
    quickReplyPayload?: string | null;
  };
}): MetaCloudSendRequest {
  const { delivery, template } = params;
  if (!delivery.destination) {
    throw createMetaCloudMissingDestinationError();
  }

  const components: MetaCloudTemplateComponent[] = [];

  if (template.bodyText) {
    components.push({
      type: "body",
      parameters: [
        {
          type: "text",
          text: template.bodyText,
        },
      ],
    });
  }

  if (template.quickReplyPayload) {
    components.push({
      type: "button",
      sub_type: "quick_reply",
      index: "0",
      parameters: [
        {
          type: "payload",
          payload: template.quickReplyPayload,
        },
      ],
    });
  }

  return {
    messaging_product: "whatsapp",
    to: delivery.destination,
    type: "template",
    biz_opaque_callback_data: delivery.dedupeKey,
    template: {
      name: template.providerTemplateName,
      language: {
        code: template.providerLanguage,
      },
      components,
    },
  };
}

function toResponseObject<T extends object>(value: unknown): T | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as T;
  }

  return null;
}

async function parseJsonSafely(response: Response): Promise<unknown | null> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export class MetaCloudDeliveryAdapter
  implements NotificationDeliverySenderPort
{
  private readonly config?: MetaCloudConfig;
  private readonly fetchImplementation: typeof fetch;

  constructor(options: MetaCloudDeliveryAdapterOptions = {}) {
    this.config = options.config;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  async send(params: Parameters<NotificationDeliverySenderPort["send"]>[0]) {
    const config = this.config ?? readMetaCloudConfig();
    const template = mapMetaCloudTemplateRequest({
      delivery: params.delivery,
      payloads: params.payloads,
      config,
    });
    const requestBody = buildRequestBody({
      delivery: params.delivery,
      template,
    });
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      config.requestTimeoutMs
    );

    let response: Response;

    try {
      response = await this.fetchImplementation(buildMessagesEndpoint(config), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (error) {
      throw createMetaCloudNetworkError(error);
    } finally {
      clearTimeout(timeoutId);
    }

    const responseBody = await parseJsonSafely(response);

    if (!response.ok) {
      throw createMetaCloudHttpError({
        status: response.status,
        body: toResponseObject<MetaCloudErrorResponse>(responseBody),
        retryAfterHeader: response.headers.get("retry-after"),
      });
    }

    const successBody =
      toResponseObject<MetaCloudSuccessResponse>(responseBody);
    const providerMessageId = extractMetaCloudProviderMessageId(successBody);
    const providerTraceId = extractMetaCloudTraceId(successBody);

    if (!providerMessageId) {
      throw createMetaCloudMalformedSuccessError({
        providerTraceId,
      });
    }

    return {
      status: "queued" as const,
      providerMessageId,
      meta: {
        provider: META_CLOUD_PROVIDER,
        providerTemplateName: template.providerTemplateName,
        providerLanguage: template.providerLanguage,
        providerRequestKey: params.delivery.dedupeKey,
        ...(providerTraceId ? { providerTraceId } : {}),
      },
    };
  }
}

export function createMetaCloudDeliveryAdapter(
  options?: MetaCloudDeliveryAdapterOptions
): NotificationDeliverySenderPort {
  return new MetaCloudDeliveryAdapter(options);
}
