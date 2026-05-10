import { reconcileCreditCardBillIds } from "./credit-card-bill-reconciliation";

type MockRow = {
  transactionId: string;
  creditCardAccountId: string;
  creditCardId: string;
  userId: string;
  billId: string | null;
  creditCardBillId: string | null;
  billIdPlaceholder: string | null;
};

type TransactionWhere = {
  transactionId?: { in: string[] };
  creditCardAccountId?: string;
  creditCardId?: string;
  userId?: string;
  billId?: string | null;
  billIdPlaceholder?: string | null;
};

type UpdateManyArgs = {
  where: TransactionWhere;
  data: Partial<
    Pick<MockRow, "billId" | "billIdPlaceholder" | "creditCardBillId">
  >;
};

type MockTransactionClient = {
  creditCardTransaction: {
    updateMany: (args: UpdateManyArgs) => Promise<{ count: number }>;
  };
};

type TransactionCallback = (
  tx: MockTransactionClient
) => Promise<unknown> | unknown;

const matchesWhere = (row: MockRow, where: TransactionWhere) => {
  if (
    where.transactionId &&
    !where.transactionId.in.includes(row.transactionId)
  ) {
    return false;
  }
  if (
    where.creditCardAccountId !== undefined &&
    row.creditCardAccountId !== where.creditCardAccountId
  ) {
    return false;
  }
  if (
    where.creditCardId !== undefined &&
    row.creditCardId !== where.creditCardId
  ) {
    return false;
  }
  if (where.userId !== undefined && row.userId !== where.userId) {
    return false;
  }
  if (where.billId !== undefined && row.billId !== where.billId) {
    return false;
  }
  if (
    where.billIdPlaceholder !== undefined &&
    row.billIdPlaceholder !== where.billIdPlaceholder
  ) {
    return false;
  }
  return true;
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
    creditCardBill: {
      findMany: jest.fn(),
    },
  },
}));

const { prisma } = jest.requireMock("@/lib/prisma");

describe("credit-card-bill-reconciliation transactions", () => {
  let rows: MockRow[];

  beforeEach(() => {
    jest.clearAllMocks();
    rows = [
      {
        transactionId: "tx-1",
        creditCardAccountId: "card-1",
        creditCardId: "internal-card-1",
        userId: "user-1",
        billId: null,
        creditCardBillId: null,
        billIdPlaceholder: null,
      },
    ];
    prisma.creditCardBill.findMany.mockResolvedValue([
      { id: "internal-bill-1", billId: "bill-1" },
    ]);
  });

  it("updates billId and placeholder when transaction succeeds", async () => {
    prisma.$transaction.mockImplementation(
      async (callback: TransactionCallback) => {
        const tx = {
          creditCardTransaction: {
            updateMany: jest.fn(async ({ where, data }: UpdateManyArgs) => {
              let count = 0;
              rows = rows.map(row => {
                if (!matchesWhere(row, where)) {
                  return row;
                }
                count += 1;
                return { ...row, ...data };
              });
              return { count };
            }),
          },
        };
        return callback(tx);
      }
    );

    const result = await reconcileCreditCardBillIds(
      {
        id: "internal-card-1",
        creditCardAccountId: "card-1",
        userId: "user-1",
        billIds: ["bill-1"],
      },
      [{ transactionId: "tx-1", billId: "bill-1" }]
    );

    expect(result).toEqual({ billIdUpdated: 1, billIdPlaceholderUpdated: 1 });
    expect(rows[0]).toMatchObject({
      billId: "bill-1",
      creditCardBillId: "internal-bill-1",
      billIdPlaceholder: "bill-1",
    });
  });

  it("sets creditCardBillId using the bill from the same card", async () => {
    rows.push({
      transactionId: "tx-1",
      creditCardAccountId: "card-2",
      creditCardId: "internal-card-2",
      userId: "user-2",
      billId: null,
      creditCardBillId: null,
      billIdPlaceholder: null,
    });

    prisma.$transaction.mockImplementation(
      async (callback: TransactionCallback) => {
        const tx = {
          creditCardTransaction: {
            updateMany: jest.fn(async ({ where, data }: UpdateManyArgs) => {
              let count = 0;
              rows = rows.map(row => {
                if (!matchesWhere(row, where)) {
                  return row;
                }
                count += 1;
                return { ...row, ...data };
              });
              return { count };
            }),
          },
        };
        return callback(tx);
      }
    );

    const bills = [
      {
        id: "bill-card-1",
        billId: "shared-bill",
        creditCardId: "internal-card-1",
      },
      {
        id: "bill-card-2",
        billId: "shared-bill",
        creditCardId: "internal-card-2",
      },
    ];
    prisma.creditCardBill.findMany.mockImplementationOnce(
      async ({
        where,
      }: {
        where: { creditCardId: string; billId: { in: string[] } };
      }) =>
        bills
          .filter(
            bill =>
              bill.creditCardId === where.creditCardId &&
              where.billId.in.includes(bill.billId)
          )
          .map(({ id, billId }) => ({ id, billId }))
    );

    await reconcileCreditCardBillIds(
      {
        id: "internal-card-1",
        creditCardAccountId: "card-1",
        userId: "user-1",
        billIds: ["shared-bill"],
      },
      [{ transactionId: "tx-1", billId: "shared-bill" }]
    );

    expect(prisma.creditCardBill.findMany).toHaveBeenCalledWith({
      where: {
        creditCardId: "internal-card-1",
        billId: { in: ["shared-bill"] },
      },
      select: { id: true, billId: true },
    });
    expect(rows[0]).toMatchObject({
      billId: "shared-bill",
      creditCardBillId: "bill-card-1",
    });
    expect(rows[1]).toMatchObject({
      billId: null,
      creditCardBillId: null,
    });
  });

  it("uses a pre-fetched bill map without querying bills again", async () => {
    prisma.$transaction.mockImplementation(
      async (callback: TransactionCallback) => {
        const tx = {
          creditCardTransaction: {
            updateMany: jest.fn(async ({ where, data }: UpdateManyArgs) => {
              let count = 0;
              rows = rows.map(row => {
                if (!matchesWhere(row, where)) {
                  return row;
                }
                count += 1;
                return { ...row, ...data };
              });
              return { count };
            }),
          },
        };
        return callback(tx);
      }
    );

    const result = await reconcileCreditCardBillIds(
      {
        id: "internal-card-1",
        creditCardAccountId: "card-1",
        userId: "user-1",
        billIds: ["bill-1"],
      },
      [{ transactionId: "tx-1", billId: "bill-1" }],
      {
        creditCardBillIdByExternalBillId: new Map([
          ["bill-1", "prefetched-bill-1"],
        ]),
      }
    );

    expect(result.billIdUpdated).toBe(1);
    expect(prisma.creditCardBill.findMany).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({
      billId: "bill-1",
      creditCardBillId: "prefetched-bill-1",
    });
  });

  it("rolls back in-memory updates when transaction callback throws", async () => {
    prisma.$transaction.mockImplementation(
      async (callback: TransactionCallback) => {
        const originalRows = rows.map(row => ({ ...row }));
        const tx = {
          creditCardTransaction: {
            updateMany: jest.fn(async ({ where, data }: UpdateManyArgs) => {
              let count = 0;
              rows = rows.map(row => {
                if (!matchesWhere(row, where)) {
                  return row;
                }
                count += 1;
                return { ...row, ...data };
              });

              if (where.billIdPlaceholder === null) {
                throw new Error("placeholder update failed");
              }

              return { count };
            }),
          },
        };

        try {
          return await callback(tx);
        } catch (error) {
          rows = originalRows;
          throw error;
        }
      }
    );

    await expect(
      reconcileCreditCardBillIds(
        {
          id: "internal-card-1",
          creditCardAccountId: "card-1",
          userId: "user-1",
          billIds: ["bill-1"],
        },
        [{ transactionId: "tx-1", billId: "bill-1" }]
      )
    ).rejects.toThrow(
      "Failed to reconcile credit card bill IDs for internal card internal-card-1 (card-1)"
    );

    expect(rows[0]).toMatchObject({
      billId: null,
      creditCardBillId: null,
      billIdPlaceholder: null,
    });
  });
});
