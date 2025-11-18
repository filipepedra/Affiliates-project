import { filterTransactionsByCustomPeriod } from "@/hooks/unified-transactions-shared";
import {
  getCustomMonthEnd,
  getCustomMonthStart,
} from "@/lib/transactions/date-utils";

interface TestTransaction {
  id: string;
  transactionDateTime: string;
}

describe("filterTransactionsByCustomPeriod", () => {
  const getDate = (transaction: TestTransaction) =>
    new Date(transaction.transactionDateTime);

  it("includes only transactions within the period when monthStartDay <= 14", () => {
    const periodReferenceDate = new Date("2024-10-15T00:00:00.000Z");
    const periodStart = getCustomMonthStart(periodReferenceDate, 5);
    const periodEnd = getCustomMonthEnd(periodReferenceDate, 5);

    const transactions: TestTransaction[] = [
      {
        id: "before",
        transactionDateTime: new Date(periodStart.getTime() - 1).toISOString(),
      },
      {
        id: "start",
        transactionDateTime: new Date(periodStart.getTime()).toISOString(),
      },
      {
        id: "middle",
        transactionDateTime: new Date(
          periodStart.getTime() + 10 * 24 * 60 * 60 * 1000
        ).toISOString(),
      },
      {
        id: "end",
        transactionDateTime: new Date(periodEnd.getTime()).toISOString(),
      },
      {
        id: "after",
        transactionDateTime: new Date(periodEnd.getTime() + 1).toISOString(),
      },
    ];

    const filtered = filterTransactionsByCustomPeriod(
      transactions,
      periodStart,
      periodEnd,
      getDate
    );

    expect(filtered.map(transaction => transaction.id)).toEqual([
      "start",
      "middle",
      "end",
    ]);
  });

  it("includes the correct range when monthStartDay >= 15 (previous month)", () => {
    const periodReferenceDate = new Date("2024-10-20T00:00:00.000Z");
    const periodStart = getCustomMonthStart(periodReferenceDate, 20);
    const periodEnd = getCustomMonthEnd(periodReferenceDate, 20);

    const transactions: TestTransaction[] = [
      {
        id: "before",
        transactionDateTime: new Date(periodStart.getTime() - 1).toISOString(),
      },
      {
        id: "start",
        transactionDateTime: new Date(periodStart.getTime()).toISOString(),
      },
      {
        id: "middle",
        transactionDateTime: new Date(
          periodStart.getTime() +
            Math.floor((periodEnd.getTime() - periodStart.getTime()) / 2)
        ).toISOString(),
      },
      {
        id: "end",
        transactionDateTime: new Date(periodEnd.getTime()).toISOString(),
      },
      {
        id: "after",
        transactionDateTime: new Date(periodEnd.getTime() + 1).toISOString(),
      },
    ];

    const filtered = filterTransactionsByCustomPeriod(
      transactions,
      periodStart,
      periodEnd,
      getDate
    );

    expect(filtered.map(transaction => transaction.id)).toEqual([
      "start",
      "middle",
      "end",
    ]);
  });
});
