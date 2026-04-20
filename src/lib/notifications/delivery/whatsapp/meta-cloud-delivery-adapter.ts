import type { NotificationDeliverySenderPort } from "../../ports";
import type { NotificationTextDeliverySenderPort } from "../../ports";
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
  MetaCloudTextSendRequest,
  MetaCloudSuccessResponse,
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
    userId: string;
    periodKey: string;
    dedupeKey: string;
    destination: string | null;
  };
  template: {
    providerTemplateName: string;
    providerLanguage: MetaCloudSendRequest["template"]["language"]["code"];
    bodyText: string;
    quickReplyButtons?: Array<{
      index: number;
      payload: string;
      text: string;
    }>;
  };
}): MetaCloudSendRequest {
  const { delivery, template } = params;
  if (!delivery.destination) {
    throw createMetaCloudMissingDestinationError();
  }

  const components: MetaCloudSendRequest["template"]["components"] = [
    {
      type: "body",
      parameters: [
        {
          type: "text",
          text: template.bodyText,
        },
      ],
    },
  ];

  if (template.quickReplyButtons?.length) {
    const button = template.quickReplyButtons[0];
    if (button) {
      components.push({
        type: "button",
        sub_type: "quick_reply",
        index: String(button.index),
        parameters: [
          {
            type: "payload",
            payload: button.payload,
          },
        ],
      });
    }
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

async function sendTextMessage(params: {
  config: MetaCloudConfig;
  destination: string;
  body: string;
  fetchImplementation: typeof fetch;
}): Promise<MetaCloudSuccessResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    params.config.requestTimeoutMs
  );

  try {
    const response = await params.fetchImplementation(
      buildMessagesEndpoint(params.config),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: params.destination,
          type: "text",
          text: {
            preview_url: false,
            body: params.body,
          },
        } satisfies MetaCloudTextSendRequest),
        signal: controller.signal,
      }
    );
    const body = await parseJsonSafely(response);
    if (!response.ok) {
      throw createMetaCloudHttpError({
        status: response.status,
        body: toResponseObject(body),
        retryAfterHeader: response.headers.get("retry-after"),
      });
    }
    return toResponseObject<MetaCloudSuccessResponse>(body) ?? {};
  } finally {
    clearTimeout(timeoutId);
  }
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
  implements NotificationDeliverySenderPort, NotificationTextDeliverySenderPort
{
  private readonly config?: MetaCloudConfig;
  private readonly fetchImplementation: typeof fetch;

  constructor(options: MetaCloudDeliveryAdapterOptions = {}) {
    this.config = options.config;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  async sendText(params: { destination: string; body: string }) {
    const config = this.config ?? readMetaCloudConfig();
    const response = await sendTextMessage({
      config,
      destination: params.destination,
      body: params.body,
      fetchImplementation: this.fetchImplementation,
    });
    return {
      providerMessageId: extractMetaCloudProviderMessageId(response),
      meta: {
        provider: META_CLOUD_PROVIDER,
        providerTraceId: extractMetaCloudTraceId(response) ?? undefined,
      },
    };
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
): NotificationDeliverySenderPort & NotificationTextDeliverySenderPort {
  return new MetaCloudDeliveryAdapter(options);
}
