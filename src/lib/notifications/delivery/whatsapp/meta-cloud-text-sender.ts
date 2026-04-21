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
import type {
  MetaCloudConfig,
  MetaCloudErrorResponse,
  MetaCloudSuccessResponse,
} from "./meta-cloud-types";

type MetaCloudTextMessageSenderOptions = {
  config?: MetaCloudConfig;
  fetchImplementation?: typeof fetch;
};

type MetaCloudTextMessageSendParams = {
  destination: string | null;
  body: string;
  replyMessageId?: string | null;
};

function buildMessagesEndpoint(config: MetaCloudConfig): string {
  return `${config.apiBaseUrl}/${config.apiVersion}/${config.phoneNumberId}/messages`;
}

function buildTextRequestBody(params: MetaCloudTextMessageSendParams) {
  if (!params.destination) {
    throw createMetaCloudMissingDestinationError();
  }

  return {
    messaging_product: "whatsapp" as const,
    to: params.destination,
    type: "text" as const,
    text: {
      body: params.body,
      preview_url: false,
    },
    ...(params.replyMessageId
      ? {
          context: {
            message_id: params.replyMessageId,
          },
        }
      : {}),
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

export async function sendMetaCloudTextMessage(
  params: MetaCloudTextMessageSendParams,
  options: MetaCloudTextMessageSenderOptions = {}
): Promise<{
  status: "queued";
  providerMessageId: string;
  meta: {
    provider: typeof META_CLOUD_PROVIDER;
    providerRequestKey?: string;
    providerTraceId?: string;
  };
}> {
  const config = options.config ?? readMetaCloudConfig();
  const requestBody = buildTextRequestBody(params);
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    config.requestTimeoutMs
  );
  let response: Response;

  try {
    response = await (options.fetchImplementation ?? fetch)(
      buildMessagesEndpoint(config),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      }
    );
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

  const successBody = toResponseObject<MetaCloudSuccessResponse>(responseBody);
  const providerMessageId = extractMetaCloudProviderMessageId(successBody);
  const providerTraceId = extractMetaCloudTraceId(successBody);

  if (!providerMessageId) {
    throw createMetaCloudMalformedSuccessError({
      providerTraceId,
    });
  }

  return {
    status: "queued",
    providerMessageId,
    meta: {
      provider: META_CLOUD_PROVIDER,
      ...(providerTraceId ? { providerTraceId } : {}),
    },
  };
}
