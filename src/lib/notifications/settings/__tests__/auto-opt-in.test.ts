/** @jest-environment node */

import {
  NotificationChannel,
  NotificationConsentEventType,
  NotificationContactSource,
} from "@prisma/client";
import {
  applyWeeklyDigestAutoOptIn,
  hasIntentionalWhatsAppOptOut,
} from "../auto-opt-in";

const WEEKLY_DIGEST_NOTIFICATION_KIND = "weekly_digest";

function makeTxMock(overrides: {
  optOutCount?: number;
  notificationPreferenceUpsert?: jest.Mock;
  userUpdate?: jest.Mock;
  consentEventCreate?: jest.Mock;
}) {
  return {
    notificationConsentEvent: {
      count: jest.fn().mockResolvedValue(overrides.optOutCount ?? 0),
      create: overrides.consentEventCreate ?? jest.fn().mockResolvedValue({}),
    },
    notificationPreference: {
      upsert:
        overrides.notificationPreferenceUpsert ??
        jest.fn().mockResolvedValue({}),
    },
    user: {
      update: overrides.userUpdate ?? jest.fn().mockResolvedValue({}),
    },
  };
}

const BASE_PARAMS = {
  userId: "user-abc",
  phoneE164: "+5511999990000",
  source: NotificationContactSource.CLERK,
  isAlreadyOptedIn: false,
};

describe("hasIntentionalWhatsAppOptOut", () => {
  it("returns true when there is at least one OPT_OUT event", async () => {
    const tx = makeTxMock({ optOutCount: 1 });
    const result = await hasIntentionalWhatsAppOptOut({
      tx,
      userId: "user-abc",
    });
    expect(result).toBe(true);
  });

  it("returns false when there are no OPT_OUT events", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    const result = await hasIntentionalWhatsAppOptOut({
      tx,
      userId: "user-abc",
    });
    expect(result).toBe(false);
  });

  it("queries by userId, WHATSAPP channel, and OPT_OUT type", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    await hasIntentionalWhatsAppOptOut({ tx, userId: "user-abc" });
    expect(tx.notificationConsentEvent.count).toHaveBeenCalledWith({
      where: {
        userId: "user-abc",
        channel: NotificationChannel.WHATSAPP,
        eventType: NotificationConsentEventType.OPT_OUT,
      },
    });
  });
});

describe("applyWeeklyDigestAutoOptIn", () => {
  it("returns missing_valid_phone when phoneE164 is null", async () => {
    const tx = makeTxMock({});
    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      tx,
      phoneE164: null,
    });
    expect(result).toEqual({ applied: false, reason: "missing_valid_phone" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("returns already_opted_in when isAlreadyOptedIn is true", async () => {
    const tx = makeTxMock({});
    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      tx,
      isAlreadyOptedIn: true,
    });
    expect(result).toEqual({ applied: false, reason: "already_opted_in" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("returns intentional_opt_out when prior OPT_OUT exists", async () => {
    const tx = makeTxMock({ optOutCount: 1 });
    const result = await applyWeeklyDigestAutoOptIn({ ...BASE_PARAMS, tx });
    expect(result).toEqual({ applied: false, reason: "intentional_opt_out" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("applies opt-in and returns applied:true with occurredAt on happy path", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    const result = await applyWeeklyDigestAutoOptIn({ ...BASE_PARAMS, tx });
    expect(result).toMatchObject({
      applied: true,
      occurredAt: expect.any(Date),
    });
  });

  it("upserts notificationPreference and creates OPT_IN consent event on happy path", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    await applyWeeklyDigestAutoOptIn({ ...BASE_PARAMS, tx });

    expect(tx.notificationPreference.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_notificationKind: {
            userId: "user-abc",
            notificationKind: WEEKLY_DIGEST_NOTIFICATION_KIND,
          },
        },
        create: expect.objectContaining({ enabled: true }),
        update: { enabled: true },
      })
    );

    expect(tx.notificationConsentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-abc",
          channel: NotificationChannel.WHATSAPP,
          eventType: NotificationConsentEventType.OPT_IN,
          source: NotificationContactSource.CLERK,
        }),
      })
    );
  });

  it("persists phone on user.update when persistPhone is true", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      tx,
      persistPhone: true,
    });

    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          phone: "+5511999990000",
          phoneSource: NotificationContactSource.CLERK,
          whatsappOptIn: true,
        }),
      })
    );
  });

  it("does not set phone fields when persistPhone is false", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      tx,
      persistPhone: false,
    });

    const updateCall = (tx.user.update as jest.Mock).mock.calls[0][0];
    expect(updateCall.data).not.toHaveProperty("phone");
    expect(updateCall.data).not.toHaveProperty("phoneSource");
  });

  it("uses the provided now value as occurredAt", async () => {
    const tx = makeTxMock({ optOutCount: 0 });
    const fixedNow = new Date("2026-04-29T12:00:00.000Z");
    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      tx,
      now: fixedNow,
    });

    expect(result).toEqual({ applied: true, occurredAt: fixedNow });
    expect(tx.notificationConsentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ occurredAt: fixedNow }),
      })
    );
  });
});
