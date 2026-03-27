import {
  buildGroupMonthlySummary,
  type GroupMonthlySummaryData,
} from "./group-monthly-summary";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";

function getTotalAtMonth(
  summary: GroupMonthlySummaryData,
  field:
    | "monthlyTotals"
    | "userShareMonthlyTotals"
    | "monthlyExpenseTotals"
    | "monthlyIncomeTotals"
    | "userShareMonthlyExpenseTotals"
    | "userShareMonthlyIncomeTotals",
  monthIso: string
) {
  const item = summary[field].find(entry => entry.month === monthIso);
  return item?.total ?? 0;
}

describe("buildGroupMonthlySummary", () => {
  const monthStartDay = 1;
  const currentUserId = "user-1";
  const participantUserId = "user-2";
  const periods = getCustomMonthPeriods(6, monthStartDay);
  const targetMonth = periods[5];
  const targetDate = new Date(targetMonth.start.getTime() + 60 * 60 * 1000);

  it("accumulates DEBITO split totals in expense series", () => {
    const summary = buildGroupMonthlySummary({
      splits: [
        {
          id: "split-debit",
          unifiedTransactionId: "tx-debit",
          transactionDateTime: targetDate,
          creditDebitType: "DEBITO",
          participants: [
            { userId: currentUserId, shareAmountCents: 4000 },
            { userId: participantUserId, shareAmountCents: 8000 },
          ],
        },
      ],
      currentUserId,
      monthStartDay,
    });

    expect(
      getTotalAtMonth(summary, "monthlyTotals", targetMonth.start.toISOString())
    ).toBe(120);
    expect(
      getTotalAtMonth(
        summary,
        "monthlyExpenseTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(120);
    expect(
      getTotalAtMonth(
        summary,
        "monthlyIncomeTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(0);
  });

  it("accumulates CREDITO split totals in gain series", () => {
    const summary = buildGroupMonthlySummary({
      splits: [
        {
          id: "split-credit",
          unifiedTransactionId: "tx-credit",
          transactionDateTime: targetDate,
          creditDebitType: "CREDITO",
          participants: [
            { userId: currentUserId, shareAmountCents: 3000 },
            { userId: participantUserId, shareAmountCents: 5000 },
          ],
        },
      ],
      currentUserId,
      monthStartDay,
    });

    expect(
      getTotalAtMonth(summary, "monthlyTotals", targetMonth.start.toISOString())
    ).toBe(80);
    expect(
      getTotalAtMonth(
        summary,
        "monthlyIncomeTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(80);
    expect(
      getTotalAtMonth(
        summary,
        "userShareMonthlyIncomeTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(30);
  });

  it("warns and skips split when transactionDateTime is null", () => {
    const logger = { warn: jest.fn() };

    const summary = buildGroupMonthlySummary({
      splits: [
        {
          id: "split-null-date",
          unifiedTransactionId: "tx-null-date",
          transactionDateTime: null,
          creditDebitType: "DEBITO",
          participants: [{ userId: currentUserId, shareAmountCents: 1000 }],
        },
      ],
      currentUserId,
      monthStartDay,
      logger,
    });

    expect(logger.warn).toHaveBeenCalledWith(
      "[buildGroupMonthlySummary] Split missing or invalid transactionDateTime",
      expect.objectContaining({ splitId: "split-null-date" })
    );
    expect(summary.monthlyTotals.every(item => item.total === 0)).toBe(true);
  });

  it("warns and skips split when creditDebitType is null", () => {
    const logger = { warn: jest.fn() };

    const summary = buildGroupMonthlySummary({
      splits: [
        {
          id: "split-null-type",
          unifiedTransactionId: "tx-null-type",
          transactionDateTime: targetDate,
          creditDebitType: null,
          participants: [{ userId: currentUserId, shareAmountCents: 1000 }],
        },
      ],
      currentUserId,
      monthStartDay,
      logger,
    });

    expect(logger.warn).toHaveBeenCalledWith(
      "[buildGroupMonthlySummary] Split missing creditDebitType",
      expect.objectContaining({ splitId: "split-null-type" })
    );
    expect(summary.monthlyTotals.every(item => item.total === 0)).toBe(true);
  });

  it("keeps user share as zero when current user is not a participant", () => {
    const summary = buildGroupMonthlySummary({
      splits: [
        {
          id: "split-no-user",
          unifiedTransactionId: "tx-no-user",
          transactionDateTime: targetDate,
          creditDebitType: "DEBITO",
          participants: [{ userId: participantUserId, shareAmountCents: 1000 }],
        },
      ],
      currentUserId,
      monthStartDay,
    });

    expect(
      getTotalAtMonth(
        summary,
        "userShareMonthlyTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(0);
    expect(
      getTotalAtMonth(
        summary,
        "userShareMonthlyExpenseTotals",
        targetMonth.start.toISOString()
      )
    ).toBe(0);
  });
});
