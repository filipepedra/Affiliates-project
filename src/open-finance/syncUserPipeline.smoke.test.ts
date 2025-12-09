import { syncUserPipeline } from "./syncUserPipeline";
import { SyncMode, SyncTrigger, SyncJobStatus } from "@prisma/client";

jest.mock("@/lib/prisma", () => {
  const syncJob = { update: jest.fn() };
  const user = { findUnique: jest.fn() };
  return { prisma: { syncJob, user } };
});
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/sync-steps", () => ({
  syncConsentsForUser: jest.fn().mockResolvedValue({ consents: [{ status: "AUTHORISED" }], synced: 1 }),
  syncAccountsForUser: jest.fn().mockResolvedValue({ accounts: [], synced: 0 }),
  syncAccountTransactions: jest.fn().mockResolvedValue({ synced: 0 }),
  syncCreditCardsForUser: jest.fn().mockResolvedValue({ creditCards: [], synced: 0 }),
  syncCreditCardBills: jest.fn().mockResolvedValue({ synced: 0 }),
  syncCreditCardTransactions: jest.fn().mockResolvedValue({ synced: 0 }),
}));

jest.mock("@/lib/sync-new-unified-transactions", () => ({
  syncNewUnifiedTransactionsWithoutCategories: jest.fn().mockResolvedValue({}),
}));

jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn().mockResolvedValue(undefined) },
}));

describe("syncUserPipeline (smoke)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.syncJob.update.mockResolvedValue({});
    prisma.user.findUnique.mockResolvedValue({
      id: "user-1",
      cpf: "123.456.789-00",
      cpfNumbers: null,
    });
  });

  it("updates job to RUNNING when syncJob exists and completes successfully", async () => {
    await expect(
      syncUserPipeline({
        jobId: "job-1",
        userId: "user-1",
        mode: SyncMode.AUTO,
        trigger: SyncTrigger.CRON,
      })
    ).resolves.not.toThrow();

    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-1" },
        data: expect.objectContaining({ status: SyncJobStatus.RUNNING }),
      })
    );
    expect(prisma.syncJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-1" },
        data: expect.objectContaining({ status: SyncJobStatus.SUCCESS }),
      })
    );
  });
});
