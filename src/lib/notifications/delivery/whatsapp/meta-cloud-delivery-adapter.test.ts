/** @jest-environment node */

import type { NotificationPayload } from "../../contracts";
import type {
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "../../ports";
import { NotificationDeliverySendError } from "../../ports";
import { createMetaCloudDeliveryAdapter } from "./meta-cloud-delivery-adapter";
import type {
  MetaCloudConfig,
  MetaCloudSendRequest,
  MetaCloudTemplateComponent,
} from "./meta-cloud-types";

function buildConfig(
  overrides: Partial<MetaCloudConfig> = {}
): MetaCloudConfig {
  return {
    apiBaseUrl: "https://graph.facebook.com",
    apiVersion: "v23.0",
    phoneNumberId: "phone-number-id",
    accessToken: "secret-token",
    weeklyDigestTemplateName: "weekly_digest_v1",
    requestTimeoutMs: 10_000,
    ...overrides,
  };
}

function buildRun(
  overrides: Partial<PersistedNotificationRun> = {}
): PersistedNotificationRun {
  return {
    id: "run-1",
    userId: "user-1",
    status: "PROCESSING",
    triggerSource: "manual",
    notificationType: "weekly_digest",
    periodKey: "2026-W09",
    dedupeKey: "notif:user-1:2026-W09",
    meta: {},
    error: null,
    startedAt: "2026-03-01T03:10:00.000Z",
    finishedAt: null,
    createdAt: "2026-03-01T03:10:00.000Z",
    updatedAt: "2026-03-01T03:10:00.000Z",
    ...overrides,
  };
}

function buildDelivery(
  overrides: Partial<PersistedNotificationDelivery> = {}
): PersistedNotificationDelivery {
  return {
    id: "delivery-1",
    notificationRunId: "run-1",
    userId: "user-1",
    channel: "WHATSAPP",
    status: "PENDING",
    dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
    periodKey: "2026-W09",
    destination: "+5511999999999",
    attemptCount: 0,
    providerMessageId: null,
    error: null,
    meta: {},
    queuedAt: null,
    sentAt: null,
    failedAt: null,
    createdAt: "2026-03-01T03:11:00.000Z",
    updatedAt: "2026-03-01T03:11:00.000Z",
    ...overrides,
  };
}

function buildPayload(
  overrides: Partial<NotificationPayload> = {}
): NotificationPayload {
  return {
    id: "payload-1",
    notificationKind: "weekly_digest",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T03:00:00.000Z",
      endAt: "2026-03-01T02:59:59.999Z",
    },
    content: {
      title: "Resumo semanal",
      summary: "Seu saldo ficou positivo.",
      highlights: [
        {
          id: "highlight-1",
          text: "Receitas cresceram na semana.",
        },
      ],
      cta: {
        label: "Ver mais",
        actionKey: "open_app",
      },
      locale: "pt-BR",
    },
    metadata: {
      priority: 70,
      candidateId: "candidate-1",
      dedupeKey: "weekly_digest:whatsapp:user-1:2026-W09",
      idempotencyKey: "notif:user-1:2026-W09",
      tags: ["weekly_digest"],
    },
    ...overrides,
  };
}

function createResponse(
  status: number,
  body: unknown,
  headers?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

async function captureDeliveryError(
  params: ReturnType<typeof buildAdapter>["sendParams"],
  adapter: ReturnType<typeof createMetaCloudDeliveryAdapter>
): Promise<NotificationDeliverySendError> {
  try {
    await adapter.send(params);
  } catch (error) {
    expect(error).toBeInstanceOf(NotificationDeliverySendError);
    return error as NotificationDeliverySendError;
  }

  throw new Error("Expected adapter.send to throw");
}

function buildAdapter(options?: {
  config?: MetaCloudConfig;
  fetchMock?: jest.Mock;
}) {
  const fetchMock =
    options?.fetchMock ??
    jest.fn().mockResolvedValue(
      createResponse(200, {
        messaging_product: "whatsapp",
        messages: [{ id: "wamid.123" }],
      })
    );
  const adapter = createMetaCloudDeliveryAdapter({
    config: options?.config ?? buildConfig(),
    fetchImplementation: fetchMock as unknown as typeof fetch,
  });
  const sendParams = {
    run: buildRun(),
    delivery: buildDelivery(),
    payloads: [buildPayload()],
  };

  return { adapter, fetchMock, sendParams };
}

describe("MetaCloudDeliveryAdapter", () => {
  it("queued_success", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(200, {
          messaging_product: "whatsapp",
          messages: [{ id: "wamid.queued.1" }],
          fbtrace_id: "trace-queued",
        })
      ),
    });

    const result = await adapter.send(sendParams);

    expect(result).toEqual({
      status: "queued",
      providerMessageId: "wamid.queued.1",
      meta: {
        provider: "meta_cloud_api",
        providerTemplateName: "weekly_digest_v1",
        providerLanguage: "pt_BR",
        providerRequestKey: "weekly_digest:whatsapp:user-1:2026-W09",
        providerTraceId: "trace-queued",
      },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://graph.facebook.com/v23.0/phone-number-id/messages",
      expect.objectContaining({
        method: "POST",
      })
    );
  });

  it("template_mapping", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter();

    await adapter.send({
      ...sendParams,
      payloads: [
        buildPayload({
          content: {
            title: "Resumo semanal",
            summary: "Seu saldo ficou positivo.",
            highlights: [
              { id: "highlight-1", text: "Receitas cresceram." },
              { id: "highlight-2", text: "Despesas ficaram sob controle." },
            ],
            cta: {
              label: "Ver detalhes",
              actionKey: "ignored_cta",
            },
            locale: "pt-BR",
          },
        }),
      ],
    });

    const request = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body)
    ) as MetaCloudSendRequest;

    expect(request.biz_opaque_callback_data).toBe(
      "weekly_digest:whatsapp:user-1:2026-W09"
    );
    expect(request.template.name).toBe("weekly_digest_v1");
    expect(request.template.language.code).toBe("pt_BR");
    const bodyComponent = request.template.components[0] as Extract<
      MetaCloudTemplateComponent,
      { type: "body" }
    >;

    expect(bodyComponent.parameters[0].text).toBe(
      "Resumo semanal Seu saldo ficou positivo. - Receitas cresceram. - Despesas ficaram sob controle."
    );
    expect(request.template.components[1]).toEqual({
      type: "button",
      sub_type: "quick_reply",
      index: "0",
      parameters: [
        {
          type: "payload",
          payload: "ignored_cta",
        },
      ],
    });
  });

  it("template_mapping_weekly_digest_v3_skips_body_component", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter({
      config: buildConfig({
        weeklyDigestTemplateName: "weekly_digest_v3",
      }),
    });

    await adapter.send(sendParams);

    const request = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body)
    ) as MetaCloudSendRequest;

    expect(request.template.name).toBe("weekly_digest_v3");
    expect(request.template.components).toEqual([
      {
        type: "button",
        sub_type: "quick_reply",
        index: "0",
        parameters: [
          {
            type: "payload",
            payload: "open_app",
          },
        ],
      },
    ]);
  });

  it("payload_count_guard", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter();

    const error = await captureDeliveryError(
      {
        ...sendParams,
        payloads: [buildPayload(), buildPayload({ id: "payload-2" })],
      },
      adapter
    );

    expect(error.normalizedError).toMatchObject({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "invalid_payload_count",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("locale_guard", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter();

    const error = await captureDeliveryError(
      {
        ...sendParams,
        payloads: [
          buildPayload({
            content: {
              ...buildPayload().content,
              locale: "en-US",
            },
          }),
        ],
      },
      adapter
    );

    expect(error.normalizedError).toMatchObject({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "unsupported_locale",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("missing_destination_guard", async () => {
    const { adapter, sendParams, fetchMock } = buildAdapter();

    const error = await captureDeliveryError(
      {
        ...sendParams,
        delivery: buildDelivery({
          destination: null,
        }),
      },
      adapter
    );

    expect(error.message).toBe(
      "WhatsApp adapter requires a destination phone number"
    );
    expect(error.normalizedError).toMatchObject({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "missing_destination",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("terminal_auth_error", async () => {
    const { adapter, sendParams } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(401, {
          error: {
            message: "invalid oauth access token",
            code: 190,
            error_subcode: 33,
            fbtrace_id: "trace-auth",
          },
        })
      ),
    });

    const error = await captureDeliveryError(sendParams, adapter);

    expect(error.message).toBe(
      "WhatsApp provider rejected delivery credentials"
    );
    expect(error.normalizedError).toEqual({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "auth_or_configuration_error",
      httpStatus: 401,
      providerCode: "190",
      providerSubcode: "33",
      providerTraceId: "trace-auth",
    });
  });

  it("terminal_validation_error", async () => {
    const { adapter, sendParams } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(422, {
          error: {
            message:
              "Raw provider detail that should stay private: template body mismatch",
            code: 131026,
            fbtrace_id: "trace-validation",
          },
        })
      ),
    });

    const error = await captureDeliveryError(sendParams, adapter);

    expect(error.message).toBe("WhatsApp provider rejected template request");
    expect(error.normalizedError).toMatchObject({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "template_request_rejected",
      httpStatus: 422,
      providerCode: "131026",
      providerTraceId: "trace-validation",
    });
    expect(JSON.stringify(error.normalizedError)).not.toContain(
      "template body mismatch"
    );
  });

  it("retryable_rate_limit", async () => {
    const { adapter, sendParams } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(
          429,
          {
            error: {
              message: "Too many requests",
              code: 80007,
              fbtrace_id: "trace-rate-limit",
            },
          },
          {
            "Retry-After": "17",
          }
        )
      ),
    });

    const error = await captureDeliveryError(sendParams, adapter);

    expect(error.normalizedError).toEqual({
      provider: "meta_cloud_api",
      failureClass: "retryable",
      reasonCode: "rate_limited",
      httpStatus: 429,
      providerCode: "80007",
      providerTraceId: "trace-rate-limit",
      retryAfterSeconds: 17,
    });
  });

  it("retryable_network_error", async () => {
    const abortError = Object.assign(new Error("request aborted"), {
      name: "AbortError",
    });
    const { adapter, sendParams } = buildAdapter({
      fetchMock: jest.fn().mockRejectedValue(abortError),
    });

    const error = await captureDeliveryError(sendParams, adapter);

    expect(error.message).toBe("WhatsApp delivery request timed out");
    expect(error.normalizedError).toEqual({
      provider: "meta_cloud_api",
      failureClass: "retryable",
      reasonCode: "request_timeout",
    });
  });

  it("malformed_success_response", async () => {
    const { adapter, sendParams } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(200, {
          messaging_product: "whatsapp",
          messages: [{}],
          fbtrace_id: "trace-missing-id",
        })
      ),
    });

    const error = await captureDeliveryError(sendParams, adapter);

    expect(error.message).toBe(
      "WhatsApp provider accepted the request without a message id"
    );
    expect(error.normalizedError).toEqual({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "missing_provider_message_id",
      providerTraceId: "trace-missing-id",
    });
  });

  it("sensitive_data_redaction", async () => {
    const delivery = buildDelivery({
      destination: "+5511888777666",
    });
    const payload = buildPayload({
      content: {
        ...buildPayload().content,
        summary: "Mensagem privada que nao deve vazar",
      },
    });
    const { adapter } = buildAdapter({
      fetchMock: jest.fn().mockResolvedValue(
        createResponse(400, {
          error: {
            message:
              "provider saw +5511888777666 and Bearer secret-token with Mensagem privada que nao deve vazar",
            code: 131000,
            fbtrace_id: "trace-redacted",
          },
        })
      ),
    });

    const error = await captureDeliveryError(
      {
        run: buildRun(),
        delivery,
        payloads: [payload],
      },
      adapter
    );

    expect(error.message).toBe("WhatsApp provider rejected template request");
    const normalizedString = JSON.stringify(error.normalizedError);
    expect(normalizedString).not.toContain("+5511888777666");
    expect(normalizedString).not.toContain("secret-token");
    expect(normalizedString).not.toContain("Mensagem privada");
  });
});
