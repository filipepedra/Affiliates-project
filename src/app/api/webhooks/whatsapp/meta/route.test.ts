/** @jest-environment node */

import { createHmac } from "crypto";

jest.mock("@/lib/notifications/control-plane/weekly-digest-interaction", () => ({
  handleWeeklyDigestInteraction: jest.fn(async () => ({
    status: "sent",
    message: "Análise enviada.",
  })),
}));

import { handleWeeklyDigestInteraction } from "@/lib/notifications/control-plane/weekly-digest-interaction";
import { GET, POST } from "./route";

const mockedHandleWeeklyDigestInteraction =
  handleWeeklyDigestInteraction as jest.MockedFunction<
    typeof handleWeeklyDigestInteraction
  >;

describe("webhook meta route", () => {
  beforeEach(() => {
    process.env.WHATSAPP_META_WEBHOOK_VERIFY_TOKEN = "verify-token";
    process.env.WHATSAPP_META_APP_SECRET = "app-secret";
    process.env.WHATSAPP_INTERACTION_SIGNING_SECRET = "interaction-secret";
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
    expect(mockedHandleWeeklyDigestInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "signed-token",
        secret: "interaction-secret",
      })
    );
  });
});
