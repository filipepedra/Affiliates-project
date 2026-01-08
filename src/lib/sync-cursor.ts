export interface HasTransactionDateTime {
  transactionDateTime: string | Date;
}

export function getLatestTransactionTimestampMs<
  T extends HasTransactionDateTime,
>(transactions: T[]): number {
  return transactions.reduce((max, tx) => {
    const time =
      typeof tx.transactionDateTime === "string"
        ? new Date(tx.transactionDateTime).getTime()
        : tx.transactionDateTime.getTime();
    if (Number.isNaN(time)) {
      return max;
    }
    return Math.max(max, time);
  }, 0);
}

export function shouldAdvanceCursor(
  latestTransactionMs: number,
  lastTransactionUpdate?: Date | null
): boolean {
  if (latestTransactionMs <= 0) {
    return false;
  }
  const lastMs = lastTransactionUpdate?.getTime() ?? 0;
  return latestTransactionMs > lastMs;
}
