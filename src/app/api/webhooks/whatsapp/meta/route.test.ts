/** @jest-environment node */

import { createHmac } from "crypto";

jest.mock("@/inngest/client", () => ({
  inngest: {
    send: jest.fn(),
  },
}));

import { inngest } from "@/inngest/client";
import { WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME } from "@/lib/notifications/control-plane/weekly-digest-interaction-events";
import { GET, POST } from "./route";

const mockedInngestSend = inngest.send as jest.MockedFunction<
  typeof inngest.send
>;

describe("webhook meta route", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "verify-token";
    process.env.WHATSAPP_META_APP_SECRET = "app-secret";
    mockedInngestSend.mockResolvedValue([] as never);
  });

  it("verifies GET challenge", async () => {
    const response = await GET(
      new Request(
        "http://localhost/api/webhooks/whatsapp/meta?hub.verify_token=verify-token&hub.challenge=abc123"
      )
    );
    expect(await response.text()).toBe("abc123");
  });

  it("rejects invalid GET token", async () => {
    const response = await GET(
      new Request(
        "http://localhost/api/webhooks/whatsapp/meta?hub.verify_token=wrong&hub.challenge=abc123"
      )
    );
    expect(response.status).toBe(403);
  });

  it("accepts signed POST and forwards quick reply payload", async () => {
    const body = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    interactive: {
                      button_reply: {
                        payload: "signed-token",
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const signature = createHmac("sha256", "app-secret")
      .update(body)
      .digest("hex");

    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": `sha256=${signature}`,
        },
        body,
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mockedInngestSend).toHaveBeenCalledWith({
      name: WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME,
      data: expect.objectContaining({
        token: "signed-token",
      }),
    });
  });

  it("rejects missing signature header", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        body: "{}",
      })
    );

    expect(response.status).toBe(403);
    expect(mockedInngestSend).not.toHaveBeenCalled();
  });

  it("rejects invalid signature prefix", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": "sha1=abcdef",
        },
        body: "{}",
      })
    );

    expect(response.status).toBe(403);
    expect(mockedInngestSend).not.toHaveBeenCalled();
  });

  it("rejects signature mismatch", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": "sha256=deadbeef",
        },
        body: "{}",
      })
    );

    expect(response.status).toBe(403);
    expect(mockedInngestSend).not.toHaveBeenCalled();
  });

  it("returns 400 for signed invalid JSON", async () => {
    const rawBody = "{";
    const signature = createHmac("sha256", "app-secret")
      .update(rawBody)
      .digest("hex");

    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": `sha256=${signature}`,
        },
        body: rawBody,
      })
    );

    expect(response.status).toBe(400);
    expect(mockedInngestSend).not.toHaveBeenCalled();
  });

  it("returns success for non quick-reply payload", async () => {
    const body = JSON.stringify({
      entry: [
        { changes: [{ value: { messages: [{ text: { body: "hello" } }] } }] },
      ],
    });
    const signature = createHmac("sha256", "app-secret")
      .update(body)
      .digest("hex");

    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": `sha256=${signature}`,
        },
        body,
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mockedInngestSend).not.toHaveBeenCalled();
  });

  it("returns 500 when enqueue fails", async () => {
    mockedInngestSend.mockRejectedValueOnce(new Error("enqueue failed"));
    const body = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    interactive: {
                      button_reply: {
                        payload: "signed-token",
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const signature = createHmac("sha256", "app-secret")
      .update(body)
      .digest("hex");

    const response = await POST(
      new Request("http://localhost/api/webhooks/whatsapp/meta", {
        method: "POST",
        headers: {
          "x-hub-signature-256": `sha256=${signature}`,
        },
        body,
      })
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      success: false,
      error: "enqueue_failed",
    });
  });
});
