/** @jest-environment node */

jest.mock("@/lib/prisma", () => ({
  prisma: {
    unifiedTransactions: {
      findMany: jest.fn(),
    },
    transactionSplit: {
      findMany: jest.fn(),
    },
  },
}));

import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { prisma } from "@/lib/prisma";
import {
  buildWeeklySnapshot,
  buildWeeklySnapshotFromFacts,
  getWeeklyPeriodFromWeekRef,
  type WeeklySnapshotSplitInfo,
} from "./index";

const mockUnifiedFindMany = prisma.unifiedTransactions.findMany as jest.Mock;
const mockSplitFindMany = prisma.transactionSplit.findMany as jest.Mock;

function tx(input: {
  id: string;
  kind: "CREDITO" | "DEBITO";
  amount: number;
  date: string;
  category?: string | null;
  sameHolder?: boolean;
  isBillPayment?: boolean;
  isInvestment?: boolean;
  brazilianAmount?: number | null;
}) {
  return {
    id: input.id,
    creditDebitType: input.kind,
    amount: input.amount,
    brazilianAmount:
      input.brazilianAmount === undefined ? null : input.brazilianAmount,
    transactionDate: new Date(input.date),
    category: input.category ?? null,
    sameHolder: input.sameHolder ?? false,
    isBillPayment: input.isBillPayment ?? false,
    isInvestment: input.isInvestment ?? false,
  };
}

function splitRow(input: {
  splitId: string;
  transactionId: string;
  transactionName?: string;
  transactionAmount: number;
  transactionDate: string;
  transactionDateTime?: string;
  category?: string | null;
  paidByUserId?: string;
  participantUserId: string;
  userShareAmountCents: number;
}) {
  const userId = input.participantUserId;
  const paidByUserId = input.paidByUserId ?? userId;

  return {
    id: input.splitId,
    groupId: "group-1",
    group: { id: "group-1", name: "Casa", icon: "🏠" },
    participants: [
      {
        userId,
        shareBps: 5000,
        shareAmountCents: input.userShareAmountCents,
        user: { id: userId, name: "User", email: "user@example.com" },
      },
      {
        userId: "other-user",
        shareBps: 5000,
        shareAmountCents: Math.max(
          0,
          Math.round(Math.abs(input.transactionAmount) * 100) -
            input.userShareAmountCents
        ),
        user: { id: "other-user", name: "Other", email: "other@example.com" },
      },
    ],
    unifiedTransaction: {
      id: input.transactionId,
      userId: paidByUserId,
      transactionName: input.transactionName ?? "Compra",
      amount: input.transactionAmount,
      brazilianAmount: null,
      currency: "BRL",
      transactionDateTime: new Date(
        input.transactionDateTime ?? `${input.transactionDate}T12:00:00.000Z`
      ),
      transactionDate: new Date(`${input.transactionDate}T00:00:00.000Z`),
      creditDebitType: "DEBITO",
      category: input.category ?? null,
    },
  };
}

function buildFacts(args?: {
  currentWeekTransactions?: ReturnType<typeof tx>[];
  previousWeekTransactions?: ReturnType<typeof tx>[];
  currentSplitsByTransactionId?: Record<string, WeeklySnapshotSplitInfo>;
  previousSplitsByTransactionId?: Record<string, WeeklySnapshotSplitInfo>;
}) {
  const period = getWeeklyPeriodFromWeekRef("2026-02-16");
  const generatedAt = new Date("2026-02-26T15:00:00.000Z");

  const snapshot = buildWeeklySnapshotFromFacts({
    userId: "user-1",
    period,
    currentWeek: {
      transactions: args?.currentWeekTransactions ?? [],
      splitsByTransactionId: args?.currentSplitsByTransactionId ?? {},
    },
    previousWeek: {
      transactions: args?.previousWeekTransactions ?? [],
      splitsByTransactionId: args?.previousSplitsByTransactionId ?? {},
    },
    generatedAt,
  });

  return { snapshot, period };
}

function metric(
  snapshot: ReturnType<typeof buildFacts>["snapshot"],
  key: string
) {
  const found = [
    ...snapshot.income.summaryMetrics,
    ...snapshot.expenses.summaryMetrics,
  ].find(item => item.key === key);
  if (!found) {
    throw new Error(`Metric not found: ${key}`);
  }
  return found;
}

function expenseBreakdown(
  snapshot: ReturnType<typeof buildFacts>["snapshot"],
  key: string
) {
  const found = snapshot.expenses.breakdowns?.find(item => item.key === key);
  if (!found) {
    throw new Error(`Breakdown not found: ${key}`);
  }
  return found;
}

describe("buildWeeklySnapshotFromFacts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("builds a WeeklySnapshot with current and previous week periods and expected schema shape", () => {
    const { snapshot, period } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "inc-1",
          kind: "CREDITO",
          amount: 100,
          date: "2026-02-17T00:00:00.000Z",
        }),
      ],
      previousWeekTransactions: [
        tx({
          id: "exp-1",
          kind: "DEBITO",
          amount: -20,
          date: "2026-02-10T00:00:00.000Z",
          category: "Mercado",
        }),
      ],
    });

    expect(snapshot.userId).toBe("user-1");
    expect(snapshot.period).toEqual(period);
    expect(snapshot.schemaVersion).toBe("1");
    expect(snapshot.generatedAt).toBe("2026-02-26T15:00:00.000Z");
    expect(snapshot.income.status).toBe("available");
    expect(snapshot.expenses.status).toBe("available");
    expect(snapshot.expenses.breakdowns?.map(b => b.key)).toEqual([
      "expense_categories_top3",
      "largest_expense_category",
      "expense_categories_all",
      "expense_categories_all_previous_week",
    ]);
  });

  it("computes total_income, total_expenses, and net_cashflow correctly for a normal week", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "inc-1",
          kind: "CREDITO",
          amount: 120.4,
          date: "2026-02-16T00:00:00.000Z",
        }),
        tx({
          id: "exp-1",
          kind: "DEBITO",
          amount: -20.15,
          date: "2026-02-17T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "exp-2",
          kind: "DEBITO",
          amount: -10,
          date: "2026-02-18T00:00:00.000Z",
          category: "Lazer",
        }),
      ],
      previousWeekTransactions: [
        tx({
          id: "prev-inc",
          kind: "CREDITO",
          amount: 100,
          date: "2026-02-09T00:00:00.000Z",
        }),
        tx({
          id: "prev-exp",
          kind: "DEBITO",
          amount: -25,
          date: "2026-02-10T00:00:00.000Z",
          category: "Mercado",
        }),
      ],
    });

    expect(metric(snapshot, "total_income")).toMatchObject({
      value: 12040,
      previousValue: 10000,
      delta: 2040,
      deltaPercent: 0.204,
    });
    expect(metric(snapshot, "total_expenses")).toMatchObject({
      value: 3015,
      previousValue: 2500,
      delta: 515,
      deltaPercent: 0.206,
    });
    expect(metric(snapshot, "net_cashflow")).toMatchObject({
      value: 9025,
      previousValue: 7500,
      delta: 1525,
    });
  });

  it("excludes sameHolder=true credits and debits from aggregation totals", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "credit-own",
          kind: "CREDITO",
          amount: 100,
          date: "2026-02-16T00:00:00.000Z",
          sameHolder: true,
        }),
        tx({
          id: "debit-own",
          kind: "DEBITO",
          amount: -80,
          date: "2026-02-17T00:00:00.000Z",
          sameHolder: true,
          category: "Transfer",
        }),
      ],
    });

    expect(metric(snapshot, "total_income").value).toBe(0);
    expect(metric(snapshot, "total_expenses").value).toBe(0);
    expect(metric(snapshot, "net_cashflow").value).toBe(0);
  });

  it("excludes bill payments and investments from both income and expense aggregations", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "bill-credit",
          kind: "CREDITO",
          amount: 50,
          date: "2026-02-16T00:00:00.000Z",
          isBillPayment: true,
        }),
        tx({
          id: "investment-credit",
          kind: "CREDITO",
          amount: 70,
          date: "2026-02-16T00:00:00.000Z",
          isInvestment: true,
        }),
        tx({
          id: "bill-debit",
          kind: "DEBITO",
          amount: -40,
          date: "2026-02-17T00:00:00.000Z",
          isBillPayment: true,
          category: "Casa",
        }),
        tx({
          id: "investment-debit",
          kind: "DEBITO",
          amount: -30,
          date: "2026-02-17T00:00:00.000Z",
          isInvestment: true,
          category: "Investimentos",
        }),
      ],
    });

    expect(metric(snapshot, "total_income").value).toBe(0);
    expect(metric(snapshot, "total_expenses").value).toBe(0);
  });

  it("applies split-adjusted expense amounts using app rules for totals and net", () => {
    const debit = tx({
      id: "split-expense",
      kind: "DEBITO",
      amount: -100,
      date: "2026-02-17T00:00:00.000Z",
      category: "Mercado",
    });

    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "income",
          kind: "CREDITO",
          amount: 300,
          date: "2026-02-16T00:00:00.000Z",
        }),
        debit,
      ],
      currentSplitsByTransactionId: {
        "split-expense": {
          id: "split-1",
          groupId: "group-1",
          groupName: "Casa",
          groupIcon: null,
          userShareAmountCents: 2500,
          totalAmountCents: 10000,
          unifiedTransactionId: "split-expense",
          transactionName: "Compra",
          transactionDateTime: "2026-02-17T12:00:00.000Z",
          transactionDate: "2026-02-17",
          category: "Mercado",
          creditDebitType: "DEBITO",
          userShareBps: 2500,
          paidByCurrentUser: true,
          paidByUserId: "user-1",
          participants: [],
        },
      },
    });

    expect(metric(snapshot, "total_expenses").value).toBe(2500);
    expect(metric(snapshot, "net_cashflow").value).toBe(27500);
  });

  it("applies split-adjusted expense amounts to category totals and Top 3 ranking", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "a",
          kind: "DEBITO",
          amount: -100,
          date: "2026-02-16T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "b",
          kind: "DEBITO",
          amount: -60,
          date: "2026-02-17T00:00:00.000Z",
          category: "Lazer",
        }),
        tx({
          id: "c",
          kind: "DEBITO",
          amount: -40,
          date: "2026-02-18T00:00:00.000Z",
          category: "Transporte",
        }),
        tx({
          id: "d",
          kind: "DEBITO",
          amount: -30,
          date: "2026-02-19T00:00:00.000Z",
          category: "Saude",
        }),
      ],
      currentSplitsByTransactionId: {
        a: {
          id: "split-a",
          groupId: "group-1",
          groupName: "Casa",
          groupIcon: null,
          userShareAmountCents: 2500,
          totalAmountCents: 10000,
          unifiedTransactionId: "a",
          transactionName: "Compra",
          transactionDateTime: "2026-02-16T12:00:00.000Z",
          transactionDate: "2026-02-16",
          category: "Mercado",
          creditDebitType: "DEBITO",
          userShareBps: 2500,
          paidByCurrentUser: true,
          paidByUserId: "user-1",
          participants: [],
        },
      },
    });

    const top3 = expenseBreakdown(snapshot, "expense_categories_top3");
    const all = expenseBreakdown(snapshot, "expense_categories_all");

    expect(all.items.map(i => [i.label, i.amount])).toEqual([
      ["Lazer", 6000],
      ["Transporte", 4000],
      ["Saude", 3000],
      ["Mercado", 2500],
    ]);
    expect(top3.items.map(i => i.label)).toEqual([
      "Lazer",
      "Transporte",
      "Saude",
    ]);
    expect(top3.items[0]).toMatchObject({ amount: 6000, rank: 1 });
  });

  it("computes largest expense category from categorized expenses and not an individual transaction", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "m1",
          kind: "DEBITO",
          amount: -60,
          date: "2026-02-16T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "m2",
          kind: "DEBITO",
          amount: -50,
          date: "2026-02-17T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "l1",
          kind: "DEBITO",
          amount: -100,
          date: "2026-02-18T00:00:00.000Z",
          category: "Lazer",
        }),
      ],
    });

    const largest = expenseBreakdown(snapshot, "largest_expense_category");
    expect(largest.items).toHaveLength(1);
    expect(largest.items[0]).toMatchObject({
      label: "Mercado",
      amount: 11000,
      rank: 1,
    });
  });

  it("excludes uncategorized expenses from category breakdowns/top3 while tracking uncategorized_expenses", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "u1",
          kind: "DEBITO",
          amount: -30,
          date: "2026-02-16T00:00:00.000Z",
          category: null,
        }),
        tx({
          id: "u2",
          kind: "DEBITO",
          amount: -20,
          date: "2026-02-17T00:00:00.000Z",
          category: UNCATEGORIZED_LABEL,
        }),
        tx({
          id: "c1",
          kind: "DEBITO",
          amount: -10,
          date: "2026-02-18T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "legacy-uncat",
          kind: "DEBITO",
          amount: -15,
          date: "2026-02-19T00:00:00.000Z",
          category: "Sem categoria",
        }),
      ],
    });

    expect(metric(snapshot, "uncategorized_expenses").value).toBe(6500);
    expect(
      expenseBreakdown(snapshot, "expense_categories_all").items.map(
        i => i.label
      )
    ).toEqual(["Mercado"]);
    expect(
      expenseBreakdown(snapshot, "expense_categories_top3").items.map(
        i => i.label
      )
    ).toEqual(["Mercado"]);
  });

  it("produces current and previous all-category breakdowns with all categorized categories sorted desc", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "c1",
          kind: "DEBITO",
          amount: -45,
          date: "2026-02-16T00:00:00.000Z",
          category: "Mercado",
        }),
        tx({
          id: "c2",
          kind: "DEBITO",
          amount: -10,
          date: "2026-02-17T00:00:00.000Z",
          category: "Lazer",
        }),
      ],
      previousWeekTransactions: [
        tx({
          id: "p1",
          kind: "DEBITO",
          amount: -50,
          date: "2026-02-10T00:00:00.000Z",
          category: "Saude",
        }),
        tx({
          id: "p2",
          kind: "DEBITO",
          amount: -20,
          date: "2026-02-11T00:00:00.000Z",
          category: "Mercado",
        }),
      ],
    });

    expect(
      expenseBreakdown(snapshot, "expense_categories_all").items.map(
        i => i.label
      )
    ).toEqual(["Mercado", "Lazer"]);
    expect(
      expenseBreakdown(
        snapshot,
        "expense_categories_all_previous_week"
      ).items.map(i => i.label)
    ).toEqual(["Saude", "Mercado"]);
  });

  it("returns available sections with zero metrics and notes when current week has no data", () => {
    const { snapshot } = buildFacts();

    expect(snapshot.income.status).toBe("available");
    expect(snapshot.expenses.status).toBe("available");
    expect(metric(snapshot, "total_income").value).toBe(0);
    expect(metric(snapshot, "total_expenses").value).toBe(0);
    expect(metric(snapshot, "net_cashflow").value).toBe(0);
    expect(snapshot.income.notes).toContain("No income transactions in period");
    expect(snapshot.expenses.notes).toContain(
      "No expense transactions in period"
    );
  });

  it("sets deltaPercent to null when previous week value is zero", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "i1",
          kind: "CREDITO",
          amount: 10,
          date: "2026-02-16T00:00:00.000Z",
        }),
        tx({
          id: "e1",
          kind: "DEBITO",
          amount: -5,
          date: "2026-02-17T00:00:00.000Z",
          category: "Mercado",
        }),
      ],
    });

    expect(metric(snapshot, "total_income").deltaPercent).toBeNull();
    expect(metric(snapshot, "total_expenses").deltaPercent).toBeNull();
    expect(metric(snapshot, "uncategorized_expenses").deltaPercent).toBeNull();
  });

  it("adds uncategorized-only note and leaves category highlights empty when all expenses are uncategorized", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "u1",
          kind: "DEBITO",
          amount: -40,
          date: "2026-02-17T00:00:00.000Z",
          category: null,
        }),
      ],
    });

    expect(snapshot.expenses.notes).toContain(
      "All expense transactions are uncategorized"
    );
    expect(expenseBreakdown(snapshot, "expense_categories_top3").items).toEqual(
      []
    );
    expect(
      expenseBreakdown(snapshot, "largest_expense_category").items
    ).toEqual([]);
    expect(metric(snapshot, "uncategorized_expenses").value).toBe(4000);
  });

  it("uses brazilianAmount for FX transactions in expense totals", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "fx",
          kind: "DEBITO",
          amount: -20,
          brazilianAmount: -80,
          date: "2026-02-17T00:00:00.000Z",
          category: "Viagens",
        }),
      ],
    });

    expect(metric(snapshot, "total_expenses").value).toBe(8000);
    expect(
      expenseBreakdown(snapshot, "expense_categories_all").items[0]
    ).toMatchObject({ label: "Viagens", amount: 8000 });
  });

  it("uses brazilianAmount for FX transactions in income totals", () => {
    const { snapshot } = buildFacts({
      currentWeekTransactions: [
        tx({
          id: "fx-inc",
          kind: "CREDITO",
          amount: 50,
          brazilianAmount: 250,
          date: "2026-02-16T00:00:00.000Z",
        }),
      ],
    });

    expect(metric(snapshot, "total_income").value).toBe(25000);
  });
});

describe("buildWeeklySnapshot loader", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("throws when provided period boundaries do not match canonical monday_to_sunday window", async () => {
    const canonicalPeriod = getWeeklyPeriodFromWeekRef("2026-02-16");

    await expect(
      buildWeeklySnapshot({
        userId: "user-1",
        period: {
          ...canonicalPeriod,
          startAt: "2026-02-15T00:00:00.000-03:00",
        },
      })
    ).rejects.toThrow(
      "Weekly snapshot period boundaries must match canonical monday_to_sunday window."
    );

    expect(mockUnifiedFindMany).not.toHaveBeenCalled();
    expect(mockSplitFindMany).not.toHaveBeenCalled();
  });

  it("loads combined current+previous week facts via Prisma and returns a snapshot", async () => {
    const period = getWeeklyPeriodFromWeekRef("2026-02-16");

    mockUnifiedFindMany.mockResolvedValue([
      tx({
        id: "prev-exp",
        kind: "DEBITO",
        amount: -50,
        date: "2026-02-10T00:00:00.000Z",
        category: "Mercado",
      }),
      tx({
        id: "curr-split",
        kind: "DEBITO",
        amount: -100,
        date: "2026-02-17T00:00:00.000Z",
        category: "Mercado",
      }),
      tx({
        id: "curr-inc",
        kind: "CREDITO",
        amount: 200,
        date: "2026-02-16T03:00:00.000Z",
      }),
    ]);
    mockSplitFindMany.mockResolvedValue([
      splitRow({
        splitId: "split-1",
        transactionId: "curr-split",
        transactionAmount: -100,
        transactionDate: "2026-02-17",
        category: "Mercado",
        participantUserId: "user-1",
        userShareAmountCents: 2500,
      }),
    ]);

    const snapshot = await buildWeeklySnapshot({ userId: "user-1", period });

    expect(mockUnifiedFindMany).toHaveBeenCalledTimes(1);
    expect(mockSplitFindMany).toHaveBeenCalledTimes(1);

    const unifiedArgs = mockUnifiedFindMany.mock.calls[0][0];
    const splitArgs = mockSplitFindMany.mock.calls[0][0];

    expect(unifiedArgs.where.userId).toBe("user-1");
    expect(unifiedArgs.where.transactionDate.gte).toEqual(
      new Date("2026-02-09T03:00:00.000Z")
    );
    expect(unifiedArgs.where.transactionDate.lte).toEqual(
      new Date("2026-02-23T02:59:59.999Z")
    );
    expect(splitArgs.where.group.members.some.status).toBe("ACTIVE");

    expect(metric(snapshot, "total_income").value).toBe(20000);
    expect(metric(snapshot, "total_expenses").value).toBe(2500);
    expect(
      expenseBreakdown(snapshot, "expense_categories_all_previous_week")
        .items[0]
    ).toMatchObject({ label: "Mercado", amount: 5000 });
  });

  it("does not leak a previous-week-only split into current-week totals", async () => {
    const period = getWeeklyPeriodFromWeekRef("2026-02-16");

    mockUnifiedFindMany.mockResolvedValue([
      tx({
        id: "prev-split-tx",
        kind: "DEBITO",
        amount: -200,
        date: "2026-02-10T00:00:00.000Z",
        category: "Mercado",
      }),
      tx({
        id: "curr-exp",
        kind: "DEBITO",
        amount: -30,
        date: "2026-02-17T00:00:00.000Z",
        category: "Lazer",
      }),
    ]);
    mockSplitFindMany.mockResolvedValue([
      splitRow({
        splitId: "split-prev",
        transactionId: "prev-split-tx",
        transactionAmount: -200,
        transactionDate: "2026-02-10",
        category: "Mercado",
        participantUserId: "user-1",
        userShareAmountCents: 5000,
      }),
    ]);

    const snapshot = await buildWeeklySnapshot({ userId: "user-1", period });

    // Current week should only contain the non-split expense
    expect(metric(snapshot, "total_expenses").value).toBe(3000);
    expect(
      expenseBreakdown(snapshot, "expense_categories_all").items.map(
        i => i.label
      )
    ).toEqual(["Lazer"]);

    // Previous week should reflect the split-adjusted amount
    expect(metric(snapshot, "total_expenses").previousValue).toBe(5000);
    expect(
      expenseBreakdown(snapshot, "expense_categories_all_previous_week")
        .items[0]
    ).toMatchObject({ label: "Mercado", amount: 5000 });
  });
});
