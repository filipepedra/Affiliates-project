import { serializeNotificationSettings } from "./notification-settings";

describe("serializeNotificationSettings", () => {
  it("formats BR phones to human-readable display while preserving E.164", () => {
    const serialized = serializeNotificationSettings({
      detectedPhoneE164: "+5521972335010",
      fallbackPhoneE164: "+5511988887777",
      effectivePhoneE164: "+5521972335010",
      effectivePhoneSource: "CLERK",
      hasValidPhone: true,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: true,
          statusLabel: "ready",
          blockingReasons: [],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          kind: "weekly_digest",
          channel: "WHATSAPP",
          enabled: true,
          blocked: false,
          blockingReasons: [],
          blockingMessage: null,
        },
      },
    });

    expect(serialized.detectedPhone).toEqual({
      e164: "+5521972335010",
      display: "+55 (21) 97233-5010",
    });
    expect(serialized.fallbackPhone).toEqual({
      e164: "+5511988887777",
      display: "+55 (11) 98888-7777",
    });
    expect(serialized.effectivePhone).toEqual({
      e164: "+5521972335010",
      display: "+55 (21) 97233-5010",
      source: "CLERK",
    });
  });

  it("keeps display null when phone is missing", () => {
    const serialized = serializeNotificationSettings({
      detectedPhoneE164: null,
      fallbackPhoneE164: null,
      effectivePhoneE164: null,
      effectivePhoneSource: null,
      hasValidPhone: false,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: false,
          statusLabel: "missing",
          blockingReasons: ["missing_valid_phone"],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          kind: "weekly_digest",
          channel: "WHATSAPP",
          enabled: false,
          blocked: true,
          blockingReasons: ["missing_valid_phone"],
          blockingMessage: "Você precisa de um celular válido para ativar.",
        },
      },
    });

    expect(serialized.detectedPhone.display).toBeNull();
    expect(serialized.fallbackPhone.display).toBeNull();
    expect(serialized.effectivePhone.display).toBeNull();
  });

  it("falls back to international formatting for non-BR numbers", () => {
    const serialized = serializeNotificationSettings({
      detectedPhoneE164: "+12025550143",
      fallbackPhoneE164: null,
      effectivePhoneE164: "+12025550143",
      effectivePhoneSource: "USER_INPUT",
      hasValidPhone: true,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: true,
          statusLabel: "ready",
          blockingReasons: [],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          kind: "weekly_digest",
          channel: "WHATSAPP",
          enabled: true,
          blocked: false,
          blockingReasons: [],
          blockingMessage: null,
        },
      },
    });

    expect(serialized.detectedPhone.display).toBe("+1 202 555 0143");
    expect(serialized.effectivePhone.display).toBe("+1 202 555 0143");
  });
});
