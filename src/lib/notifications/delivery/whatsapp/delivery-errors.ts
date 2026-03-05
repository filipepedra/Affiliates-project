import {
  NotificationDeliverySendError,
  type NormalizedNotificationDeliveryError,
  type NotificationDeliveryFailureClass,
} from "../../ports";
import type {
  MetaCloudErrorResponse,
  MetaCloudSuccessResponse,
} from "./meta-cloud-types";

export const META_CLOUD_PROVIDER = "meta_cloud_api";

function stringifyProviderCode(value?: number): string | undefined {
  return typeof value === "number" ? String(value) : undefined;
}

function buildNormalizedError(
  params: Omit<NormalizedNotificationDeliveryError, "provider">
): NormalizedNotificationDeliveryError {
  return {
    provider: META_CLOUD_PROVIDER,
    ...params,
  };
}

export function createMetaCloudSendError(params: {
  message: string;
  failureClass: NotificationDeliveryFailureClass;
  reasonCode: string;
  httpStatus?: number;
  providerCode?: number;
  providerSubcode?: number;
  providerTraceId?: string;
  retryAfterSeconds?: number;
  providerMessageId?: string | null;
}): NotificationDeliverySendError {
  return new NotificationDeliverySendError({
    message: params.message,
    normalizedError: buildNormalizedError({
      failureClass: params.failureClass,
      reasonCode: params.reasonCode,
      httpStatus: params.httpStatus,
      providerCode: stringifyProviderCode(params.providerCode),
      providerSubcode: stringifyProviderCode(params.providerSubcode),
      providerTraceId: params.providerTraceId,
      retryAfterSeconds: params.retryAfterSeconds,
    }),
    providerMessageId: params.providerMessageId,
  });
}

export function createMetaCloudConfigError(): NotificationDeliverySendError {
  return createMetaCloudSendError({
    message: "WhatsApp adapter configuration is incomplete",
    failureClass: "terminal",
    reasonCode: "configuration_missing",
  });
}

export function createMetaCloudPayloadCountError(): NotificationDeliverySendError {
  return createMetaCloudSendError({
    message: "WhatsApp adapter requires exactly one payload",
    failureClass: "terminal",
    reasonCode: "invalid_payload_count",
  });
}

export function createMetaCloudLocaleError(): NotificationDeliverySendError {
  return createMetaCloudSendError({
    message: "WhatsApp adapter cannot map the payload locale",
    failureClass: "terminal",
    reasonCode: "unsupported_locale",
  });
}

export function createMetaCloudMissingDestinationError(): NotificationDeliverySendError {
  return createMetaCloudSendError({
    message: "WhatsApp adapter requires a destination phone number",
    failureClass: "terminal",
    reasonCode: "missing_destination",
  });
}

export function createMetaCloudMalformedSuccessError(params?: {
  providerTraceId?: string;
  providerMessageId?: string | null;
}): NotificationDeliverySendError {
  return createMetaCloudSendError({
    message: "WhatsApp provider accepted the request without a message id",
    failureClass: "terminal",
    reasonCode: "missing_provider_message_id",
    providerTraceId: params?.providerTraceId,
    providerMessageId: params?.providerMessageId,
  });
}

export function extractMetaCloudProviderMessageId(
  body: MetaCloudSuccessResponse | null
): string | null {
  const providerMessageId = body?.messages?.[0]?.id;
  return providerMessageId?.trim() ? providerMessageId : null;
}

export function extractMetaCloudTraceId(
  body: MetaCloudSuccessResponse | MetaCloudErrorResponse | null
): string | undefined {
  const nestedTraceId =
    body && "error" in body ? body.error?.fbtrace_id : undefined;
  const traceId = nestedTraceId ?? body?.fbtrace_id;
  return traceId?.trim() ? traceId : undefined;
}

function classifyFailureClass(
  status: number
): NotificationDeliveryFailureClass {
  if (status === 408 || status === 429 || status >= 500) {
    return "retryable";
  }

  return "terminal";
}

function buildMessageAndReasonCode(status: number): {
  message: string;
  reasonCode: string;
} {
  if (status === 401) {
    return {
      message: "WhatsApp provider rejected delivery credentials",
      reasonCode: "auth_or_configuration_error",
    };
  }

  if (status === 429) {
    return {
      message: "WhatsApp provider rate limited delivery request",
      reasonCode: "rate_limited",
    };
  }

  if (status === 408) {
    return {
      message: "WhatsApp delivery request timed out",
      reasonCode: "request_timeout",
    };
  }

  if (status >= 500) {
    return {
      message: "WhatsApp provider failed to accept delivery request",
      reasonCode: "provider_unavailable",
    };
  }

  return {
    message: "WhatsApp provider rejected template request",
    reasonCode: "template_request_rejected",
  };
}

export function parseRetryAfterSeconds(
  headerValue?: string | null,
  nowMs = Date.now()
): number | undefined {
  if (!headerValue?.trim()) {
    return undefined;
  }

  const asNumber = Number.parseInt(headerValue, 10);
  if (Number.isFinite(asNumber) && asNumber >= 0) {
    return asNumber;
  }

  const retryAtMs = Date.parse(headerValue);
  if (Number.isNaN(retryAtMs)) {
    return undefined;
  }

  return Math.max(0, Math.ceil((retryAtMs - nowMs) / 1000));
}

export function createMetaCloudHttpError(params: {
  status: number;
  body: MetaCloudErrorResponse | null;
  retryAfterHeader?: string | null;
  nowMs?: number;
}): NotificationDeliverySendError {
  const providerError = params.body?.error;
  const { message, reasonCode } = buildMessageAndReasonCode(params.status);

  return createMetaCloudSendError({
    message,
    failureClass: classifyFailureClass(params.status),
    reasonCode,
    httpStatus: params.status,
    providerCode: providerError?.code,
    providerSubcode: providerError?.error_subcode,
    providerTraceId: extractMetaCloudTraceId(params.body),
    retryAfterSeconds:
      params.status === 429
        ? parseRetryAfterSeconds(params.retryAfterHeader, params.nowMs)
        : undefined,
  });
}

type ErrorWithName = {
  name?: string;
};

export function createMetaCloudNetworkError(
  error: unknown
): NotificationDeliverySendError {
  const errorName =
    typeof error === "object" && error !== null
      ? (error as ErrorWithName).name
      : undefined;

  if (errorName === "AbortError") {
    return createMetaCloudSendError({
      message: "WhatsApp delivery request timed out",
      failureClass: "retryable",
      reasonCode: "request_timeout",
    });
  }

  return createMetaCloudSendError({
    message: "WhatsApp delivery request could not reach the provider",
    failureClass: "retryable",
    reasonCode: "network_error",
  });
}
