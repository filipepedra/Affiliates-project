/** @jest-environment node */

import { __private__, executeGetUserData } from "./get-user-data";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
  },
}));

const { prisma } = jest.requireMock("@/lib/prisma") as {
  prisma: {
    $transaction: jest.Mock;
  };
};

type MockTx = {
  $executeRawUnsafe: jest.Mock;
  $queryRawUnsafe: jest.Mock;
};

function createRequestContext() {
  const values = {
    userId: "user_local_123",
    clerkUserId: "user_clerk_123",
    authChannel: "web_session",
  };

  return {
    get: (key: keyof typeof values) => values[key],
  };
}

function setupTransactionMock(queryImplementation?: MockTx["$queryRawUnsafe"]) {
  const tx: MockTx = {
    $executeRawUnsafe: jest.fn().mockResolvedValue(undefined),
    $queryRawUnsafe:
      queryImplementation ?? jest.fn().mockResolvedValue([{ total: 10 }]),
  };

  prisma.$transaction.mockImplementation(
    async (callback: (value: MockTx) => Promise<unknown>) => callback(tx)
  );

  return tx;
}

describe("get_user_data tool", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("cleans markdown fences before executing the SQL", async () => {
    const tx = setupTransactionMock();

    await executeGetUserData(
      {
        sql: '```sql\nSELECT * FROM "UnifiedTransactions" WHERE "userId" = {{current_user_id}}\n```',
      },
      createRequestContext()
    );

    expect(tx.$queryRawUnsafe).toHaveBeenCalledTimes(1);
    expect(tx.$queryRawUnsafe.mock.calls[0]?.[0]).toEqual(
      expect.stringContaining('SELECT * FROM "UnifiedTransactions"')
    );
    expect(tx.$queryRawUnsafe.mock.calls[0]?.[0]).toEqual(
      expect.not.stringContaining("```")
    );
  });

  it("rejects multiple SQL statements", async () => {
    setupTransactionMock();

    await expect(
      executeGetUserData(
        {
          sql: 'SELECT * FROM "UnifiedTransactions" WHERE "userId" = {{current_user_id}}; SELECT 1',
        },
        createRequestContext()
      )
    ).rejects.toMatchObject({
      code: "invalid_sql",
      queryRejected: true,
    });
  });

  it("rejects non read-only SQL", async () => {
    setupTransactionMock();

    await expect(
      executeGetUserData(
        {
          sql: 'UPDATE "UnifiedTransactions" SET "amount" = 0 WHERE "userId" = {{current_user_id}}',
        },
        createRequestContext()
      )
    ).rejects.toMatchObject({
      code: "rejected_non_read_query",
      queryRejected: true,
    });
  });

  it("replaces the authenticated-user placeholder before execution", async () => {
    const tx = setupTransactionMock();

    await executeGetUserData(
      {
        sql: 'SELECT {{current_user_id}} AS "userId"',
      },
      createRequestContext()
    );

    expect(tx.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('$1 AS "userId"'),
      "user_local_123"
    );
    expect(tx.$queryRawUnsafe.mock.calls[0]?.[0]).toEqual(
      expect.not.stringContaining("{{current_user_id}}")
    );
  });

  it("rejects SQL that omits the authenticated-user placeholder", async () => {
    setupTransactionMock();

    await expect(
      executeGetUserData(
        {
          sql: 'SELECT * FROM "UnifiedTransactions"',
        },
        createRequestContext()
      )
    ).rejects.toMatchObject({
      code: "invalid_sql",
      queryRejected: true,
    });
  });

  it("rejects execution without an authenticated request context", async () => {
    setupTransactionMock();

    await expect(
      executeGetUserData({
        sql: 'SELECT * FROM "UnifiedTransactions" WHERE "userId" = {{current_user_id}}',
      })
    ).rejects.toMatchObject({
      code: "missing_auth_context",
    });
  });

  it("shapes timeout failures without manual tool telemetry", async () => {
    setupTransactionMock(
      jest
        .fn()
        .mockRejectedValue(
          new Error("canceling statement due to statement timeout")
        )
    );

    await expect(
      executeGetUserData(
        {
          sql: 'SELECT * FROM "UnifiedTransactions" WHERE "userId" = {{current_user_id}}',
        },
        createRequestContext()
      )
    ).rejects.toMatchObject({
      code: "timeout",
      timedOut: true,
    });
  });

  it("clips oversized result sets and marks them as truncated", async () => {
    setupTransactionMock(
      jest.fn().mockResolvedValue(
        Array.from({ length: __private__.TOOL_ROW_LIMIT + 1 }, (_, index) => ({
          row: index + 1,
        }))
      )
    );

    const result = await executeGetUserData(
      {
        sql: 'SELECT * FROM "UnifiedTransactions" WHERE "userId" = {{current_user_id}}',
      },
      createRequestContext()
    );

    expect(result.truncated).toBe(true);
    expect(result.rowCount).toBe(__private__.TOOL_ROW_LIMIT);
    expect(result.rows).toHaveLength(__private__.TOOL_ROW_LIMIT);
  });
});
