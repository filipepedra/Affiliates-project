/** @jest-environment node */

import { checkMetaWebhookSubscriptionReadiness } from "./meta-webhook-readiness";

function buildEnv(
  overrides: Partial<NodeJS.ProcessEnv> = {}
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    WHATSAPP_META_API_BASE_URL: "https://graph.facebook.com",
    WHATSAPP_META_API_VERSION: "v23.0",
    WHATSAPP_META_PHONE_NUMBER_ID: "123456789",
    WHATSAPP_META_WABA_ID: "987654321",
    WHATSAPP_META_ACCESS_TOKEN: "meta-token",
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME: "weekly_digest_v3",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe("checkMetaWebhookSubscriptionReadiness", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns configuration_missing when required config is absent", async () => {
    const fetchImplementation = jest.fn();

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv({
        WHATSAPP_META_ACCESS_TOKEN: "",
      }),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "configuration_missing",
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it("returns ready when at least one subscribed app contains messages field", async () => {
    const dateNowSpy = jest.spyOn(Date, "now").mockReturnValue(1_000);
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "app-1",
              subscribed_fields: ["messages", "message_template_status_update"],
            },
          ],
        }),
        { status: 200 }
      )
    );

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: true,
      reasonCode: "subscription_messages_active",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 1,
      graphTraceId: null,
    });
    expect(fetchImplementation).toHaveBeenCalledWith(
      expect.stringContaining("/987654321/subscribed_apps"),
      expect.any(Object)
    );
    dateNowSpy.mockRestore();
  });

  it("returns subscription_missing when subscribed_apps response is empty", async () => {
    const fetchImplementation = jest
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), { status: 200 })
      );

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "subscription_missing",
      subscribedAppCount: 0,
      messagesSubscribedAppCount: 0,
      graphTraceId: null,
    });
  });

  it("returns messages_field_missing when no app has messages in subscribed_fields", async () => {
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { id: "app-1", subscribed_fields: ["statuses"] },
            { id: "app-2" },
          ],
        }),
        { status: 200 }
      )
    );

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "messages_field_missing",
      subscribedAppCount: 2,
      messagesSubscribedAppCount: 0,
      graphTraceId: null,
    });
  });

  it("returns graph_api_error on non-2xx Graph response", async () => {
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Bad token",
            fbtrace_id: "trace-123",
          },
        }),
        { status: 401 }
      )
    );

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "graph_api_error",
      httpStatus: 401,
      graphTraceId: "trace-123",
    });
  });

  it("returns network_error when fetch throws", async () => {
    const fetchImplementation = jest
      .fn()
      .mockRejectedValue(new Error("timeout"));

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "network_error",
    });
  });

  it("returns malformed_response when Graph payload does not contain data array", async () => {
    const fetchImplementation = jest
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: "not-an-array" }), { status: 200 })
      );

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation,
      disableCache: true,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "malformed_response",
      graphTraceId: null,
    });
  });

  it("does NOT cache graph_api_error responses — second call re-invokes fetch", async () => {
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Server error" } }), {
        status: 500,
      })
    );
    const env = buildEnv({
      WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS: "60000",
    });

    await checkMetaWebhookSubscriptionReadiness({ env, fetchImplementation });
    await checkMetaWebhookSubscriptionReadiness({ env, fetchImplementation });

    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it("does NOT cache graph_api_error for 4xx responses — second call re-invokes fetch", async () => {
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Forbidden" } }), {
        status: 403,
      })
    );
    const env = buildEnv({
      WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS: "60000",
    });

    await checkMetaWebhookSubscriptionReadiness({ env, fetchImplementation });
    await checkMetaWebhookSubscriptionReadiness({ env, fetchImplementation });

    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it("uses short-lived cache to avoid repeated Graph calls", async () => {
    const dateNowSpy = jest
      .spyOn(Date, "now")
      .mockReturnValueOnce(1_000)
      .mockReturnValueOnce(1_200);
    const fetchImplementation = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "app-1",
              subscribed_fields: ["messages"],
            },
          ],
        }),
        { status: 200 }
      )
    );
    const env = buildEnv({
      WHATSAPP_WEBHOOK_READINESS_CACHE_TTL_MS: "5000",
    });

    const first = await checkMetaWebhookSubscriptionReadiness({
      env,
      fetchImplementation,
    });
    const second = await checkMetaWebhookSubscriptionReadiness({
      env,
      fetchImplementation,
    });

    expect(first.ready).toBe(true);
    expect(second.ready).toBe(true);
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
    dateNowSpy.mockRestore();
  });

  it("configuration_missing is only reachable when WABA_ID is absent or non-numeric — invariant regression guard", async () => {
    const fetchImplementation = jest.fn();

    const missingWaba = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv({ WHATSAPP_META_WABA_ID: undefined }),
      fetchImplementation,
      disableCache: true,
    });
    expect(missingWaba.reasonCode).toBe("configuration_missing");
    expect(fetchImplementation).not.toHaveBeenCalled();

    const nonNumericWaba = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv({ WHATSAPP_META_WABA_ID: "not-a-number" }),
      fetchImplementation,
      disableCache: true,
    });
    expect(nonNumericWaba.reasonCode).toBe("configuration_missing");
    expect(fetchImplementation).not.toHaveBeenCalled();

    const fullConfig = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv(),
      fetchImplementation: jest
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ data: [] }), { status: 200 })
        ),
      disableCache: true,
    });
    expect(fullConfig.reasonCode).not.toBe("configuration_missing");
  });
});
