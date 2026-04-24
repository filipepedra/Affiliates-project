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
    WHATSAPP_META_ACCESS_TOKEN: "meta-token",
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME: "weekly_digest_v3",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe("checkMetaWebhookSubscriptionReadiness", () => {
  it("returns configuration_missing when required config is absent", async () => {
    const fetchImplementation = jest.fn();

    const result = await checkMetaWebhookSubscriptionReadiness({
      env: buildEnv({
        WHATSAPP_META_ACCESS_TOKEN: "",
      }),
      fetchImplementation,
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "configuration_missing",
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it("returns ready when at least one subscribed app contains messages field", async () => {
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
    });

    expect(result).toEqual({
      ready: true,
      reasonCode: "subscription_messages_active",
      subscribedAppCount: 1,
      messagesSubscribedAppCount: 1,
      graphTraceId: null,
    });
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
    });

    expect(result).toEqual({
      ready: false,
      reasonCode: "network_error",
    });
  });
});
