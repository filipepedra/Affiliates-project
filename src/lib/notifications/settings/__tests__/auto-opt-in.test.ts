/** @jest-environment node */

import {
  NotificationChannel,
  NotificationConsentEventType,
  NotificationContactSource,
} from "@prisma/client";
import { applyWeeklyDigestAutoOptIn } from "../auto-opt-in";

function makeTransactionMock(overrides: {
  executeRaw?: jest.Mock;
  consentEventCount?: number;
  userWhatsappOptIn?: boolean;
  userUpdateResult?: object;
  consentEventCreate?: jest.Mock;
}) {
  const executeRaw =
    overrides.executeRaw ?? jest.fn().mockResolvedValue(undefined);
  const consentEventCreate =
    overrides.consentEventCreate ??
    jest.fn().mockResolvedValue({ id: "evt-1" });

  const tx = {
    $executeRaw: executeRaw,
    notificationConsentEvent: {
      count: jest.fn().mockResolvedValue(overrides.consentEventCount ?? 0),
      create: consentEventCreate,
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({
        whatsappOptIn: overrides.userWhatsappOptIn ?? false,
      }),
      update: jest.fn().mockResolvedValue(overrides.userUpdateResult ?? {}),
    },
  };

  const prismaClient = {
    $transaction: jest.fn().mockImplementation(fn => fn(tx)),
  };

  return { prismaClient, tx };
}

const BASE_PARAMS = {
  userId: "user-abc",
  phoneSource: NotificationContactSource.CLERK,
};

describe("applyWeeklyDigestAutoOptIn", () => {
  it("applies opt-in and returns applied:true when no prior opt-out and user not opted in", async () => {
    const { prismaClient, tx } = makeTransactionMock({
      consentEventCount: 0,
      userWhatsappOptIn: false,
    });

    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      prismaClient: prismaClient as never,
    });

    expect(result).toEqual({ applied: true });
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "user-abc" },
        data: expect.objectContaining({ whatsappOptIn: true }),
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

  it("returns prior_opt_out when user has previous OPT_OUT events", async () => {
    const { prismaClient, tx } = makeTransactionMock({ consentEventCount: 1 });

    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      prismaClient: prismaClient as never,
    });

    expect(result).toEqual({ applied: false, reason: "prior_opt_out" });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.notificationConsentEvent.create).not.toHaveBeenCalled();
  });

  it("returns already_opted_in when user.whatsappOptIn is already true", async () => {
    const { prismaClient, tx } = makeTransactionMock({
      consentEventCount: 0,
      userWhatsappOptIn: true,
    });

    const result = await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      prismaClient: prismaClient as never,
    });

    expect(result).toEqual({ applied: false, reason: "already_opted_in" });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.notificationConsentEvent.create).not.toHaveBeenCalled();
  });

  it("acquires the advisory lock before reading consent events", async () => {
    const callOrder: string[] = [];
    const executeRaw = jest.fn().mockImplementation(() => {
      callOrder.push("advisory_lock");
      return Promise.resolve(undefined);
    });
    const countMock = jest.fn().mockImplementation(() => {
      callOrder.push("count");
      return Promise.resolve(0);
    });

    const tx = {
      $executeRaw: executeRaw,
      notificationConsentEvent: {
        count: countMock,
        create: jest.fn().mockResolvedValue({}),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ whatsappOptIn: false }),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const prismaClient = {
      $transaction: jest.fn().mockImplementation(fn => fn(tx)),
    };

    await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      prismaClient: prismaClient as never,
    });

    expect(callOrder[0]).toBe("advisory_lock");
    expect(callOrder[1]).toBe("count");
  });

  it("counts OPT_OUT events scoped to the correct user and channel", async () => {
    const { prismaClient, tx } = makeTransactionMock({
      consentEventCount: 0,
      userWhatsappOptIn: false,
    });

    await applyWeeklyDigestAutoOptIn({
      ...BASE_PARAMS,
      prismaClient: prismaClient as never,
    });

    expect(tx.notificationConsentEvent.count).toHaveBeenCalledWith({
      where: {
        userId: "user-abc",
        channel: NotificationChannel.WHATSAPP,
        eventType: NotificationConsentEventType.OPT_OUT,
      },
    });
  });
});
