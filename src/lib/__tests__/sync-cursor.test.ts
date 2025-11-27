import {
  getLatestTransactionTimestampMs,
  shouldAdvanceCursor,
} from "@/lib/sync-cursor";

describe("sync cursor helpers", () => {
  it("returns zero when there are no transactions", () => {
    expect(getLatestTransactionTimestampMs([])).toBe(0);
  });

  it("calculates the latest timestamp regardless of order", () => {
    const transactions = [
      { transactionDateTime: "2025-11-25T10:00:00.000Z" },
      { transactionDateTime: new Date("2025-11-25T11:30:00.000Z") },
      { transactionDateTime: "2025-11-25T09:59:59.999Z" },
    ];

    expect(getLatestTransactionTimestampMs(transactions)).toBe(
      new Date("2025-11-25T11:30:00.000Z").getTime()
    );
  });

  it("does not advance cursor when latest timestamp is not newer", () => {
    const latestMs = new Date("2025-11-25T09:00:00.000Z").getTime();
    const lastUpdate = new Date("2025-11-25T10:00:00.000Z");

    expect(shouldAdvanceCursor(latestMs, lastUpdate)).toBe(false);
  });

  it("advances cursor when latest timestamp jumps ahead", () => {
    const latestMs = new Date("2025-11-25T12:00:00.000Z").getTime();
    const lastUpdate = new Date("2025-11-25T11:00:00.000Z");

    expect(shouldAdvanceCursor(latestMs, lastUpdate)).toBe(true);
  });
});
