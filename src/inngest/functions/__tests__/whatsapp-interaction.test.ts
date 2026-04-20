/** @jest-environment node */

jest.mock(
  "@/lib/notifications/control-plane/weekly-digest-interaction",
  () => ({
    handleWeeklyDigestInteraction: jest.fn(),
    WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME:
      "notifications/whatsapp.interaction.received",
  })
);

import { handleWeeklyDigestInteraction } from "@/lib/notifications/control-plane/weekly-digest-interaction";
import {
  processWhatsAppInteractionReceived,
  whatsappInteractionReceived,
} from "../whatsapp-interaction";

const mockedHandleWeeklyDigestInteraction =
  handleWeeklyDigestInteraction as jest.MockedFunction<
    typeof handleWeeklyDigestInteraction
  >;

type InngestFn = (input: {
  event: {
    data: {
      token?: unknown;
      rawBodyHash?: unknown;
    };
  };
}) => Promise<unknown>;

function getInngestFn(): InngestFn {
  return (whatsappInteractionReceived as unknown as { fn: InngestFn }).fn;
}

describe("whatsapp-interaction inngest function", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WHATSAPP_INTERACTION_SIGNING_SECRET = "interaction-secret";
    mockedHandleWeeklyDigestInteraction.mockResolvedValue({
      status: "sent",
      message: "Análise enviada.",
    });
  });

  it("process helper forwards payload to interaction handler", async () => {
    await processWhatsAppInteractionReceived({
      payload: {
        token: "signed-token",
        rawBodyHash: "hash",
      },
      interactionSecret: "interaction-secret",
    });

    expect(mockedHandleWeeklyDigestInteraction).toHaveBeenCalledWith({
      token: "signed-token",
      rawBodyHash: "hash",
      secret: "interaction-secret",
    });
  });

  it("inngest function handles valid event payload", async () => {
    const fn = getInngestFn();
    const result = await fn({
      event: {
        data: {
          token: "signed-token",
          rawBodyHash: "hash",
        },
      },
    });

    expect(result).toEqual({
      ok: true,
      status: "sent",
    });
    expect(mockedHandleWeeklyDigestInteraction).toHaveBeenCalled();
  });

  it("throws when interaction secret is missing", async () => {
    delete process.env.WHATSAPP_INTERACTION_SIGNING_SECRET;
    const fn = getInngestFn();

    await expect(
      fn({
        event: {
          data: {
            token: "signed-token",
            rawBodyHash: "hash",
          },
        },
      })
    ).rejects.toThrow("Missing WHATSAPP_INTERACTION_SIGNING_SECRET");
  });

  it("throws for invalid event payload", async () => {
    const fn = getInngestFn();

    await expect(
      fn({
        event: {
          data: {
            token: 123,
          },
        },
      })
    ).rejects.toThrow("Invalid interaction event payload");
  });
});
