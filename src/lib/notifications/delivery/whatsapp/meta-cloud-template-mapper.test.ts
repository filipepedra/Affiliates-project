/** @jest-environment node */

import type { NotificationPayload } from "../../contracts";
import { NotificationDeliverySendError } from "../../ports";
import { mapMetaCloudTemplateRequest } from "./meta-cloud-template-mapper";

function buildPayload(
  overrides?: Partial<NotificationPayload>
): NotificationPayload {
  return {
    id: "payload-1",
    notificationKind: "weekly_digest",
    period: {
      kind: "calendar_week",
      startAt: "2026-04-13T00:00:00.000Z",
      endAt: "2026-04-20T00:00:00.000Z",
      weekDefinition: "monday_to_sunday",
      label: "2026-W16",
    },
    content: {
      title: "Resumo semanal",
      summary: "Voce gastou R$ 100,00 na semana.",
      highlights: [
        {
          id: "h1",
          text: "Linha 1\tcom tab",
        },
        {
          id: "h2",
          text: "Linha 2 com\nquebra",
        },
      ],
      locale: "pt-BR",
    },
    metadata: {
      priority: 1,
      candidateId: "weekly_digest:user-1:2026-04-13",
      dedupeKey: "weekly_digest:whatsapp:user-1:2026-04-13",
      idempotencyKey: "notif:user-1:weekly_digest:2026-04-13",
      tags: ["weekly_digest"],
    },
    ...overrides,
  };
}

describe("mapMetaCloudTemplateRequest", () => {
  it("normalizes template parameter text for Meta constraints", () => {
    const result = mapMetaCloudTemplateRequest({
      delivery: {
        destination: "+5511999999999",
      },
      payloads: [buildPayload()],
      config: {
        weeklyDigestTemplateName: "weekly_digest_v2",
      },
    });

    expect(result.providerTemplateName).toBe("weekly_digest_v2");
    expect(result.providerLanguage).toBe("pt_BR");
    expect(result.bodyText).toContain("Resumo semanal");
    expect(result.bodyText).not.toMatch(/[\r\n\t]/);
    expect(result.bodyText).not.toMatch(/\s{2,}/);
  });

  it("keeps quick reply payload when a CTA is present", () => {
    const result = mapMetaCloudTemplateRequest({
      delivery: {
        destination: "+5511999999999",
      },
      payloads: [
        buildPayload({
          content: {
            ...buildPayload().content,
            cta: {
              label: "Ver análise",
              actionKey: "open_weekly_analysis:2026-04-13",
            },
          },
        }),
      ],
      config: {
        weeklyDigestTemplateName: "weekly_digest_v2",
      },
    });

    expect(result.quickReplyPayload).toBe("open_weekly_analysis:2026-04-13");
  });

  it("truncates bodyText to provider-safe length", () => {
    const longText = "a".repeat(1300);
    const result = mapMetaCloudTemplateRequest({
      delivery: {
        destination: "+5511999999999",
      },
      payloads: [
        buildPayload({
          content: {
            ...buildPayload().content,
            title: longText,
            summary: longText,
            highlights: [],
          },
        }),
      ],
      config: {
        weeklyDigestTemplateName: "weekly_digest_v2",
      },
    });

    expect(result.bodyText).not.toBeNull();
    expect(result.bodyText?.length).toBe(1024);
  });

  it("omits body text mapping for weekly_digest_v3 static-body template", () => {
    const result = mapMetaCloudTemplateRequest({
      delivery: {
        destination: "+5511999999999",
      },
      payloads: [buildPayload()],
      config: {
        weeklyDigestTemplateName: "weekly_digest_v3",
      },
    });

    expect(result.bodyText).toBeNull();
  });

  it("throws when locale is not supported", () => {
    expect(() =>
      mapMetaCloudTemplateRequest({
        delivery: {
          destination: "+5511999999999",
        },
        payloads: [
          buildPayload({
            content: {
              ...buildPayload().content,
              locale: "en-US",
            },
          }),
        ],
        config: {
          weeklyDigestTemplateName: "weekly_digest_v2",
        },
      })
    ).toThrow(NotificationDeliverySendError);
  });
});
