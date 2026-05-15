import { isItauProvider } from "@/open-finance/credit-card-transaction-dedupe";
import type {
  BillPaymentProviderScope,
  UnifiedTransaction,
} from "./bill-payment-identifier";

export function buildBillPaymentProviderScopeKey(
  transaction: Pick<
    UnifiedTransaction,
    "sourceType" | "transactionId" | "accountId" | "accountDbId"
  >
) {
  if (transaction.sourceType === "account") {
    const accountIdentity = transaction.accountDbId ?? transaction.accountId;
    return accountIdentity
      ? `${transaction.sourceType}:${accountIdentity}:${transaction.transactionId}`
      : `${transaction.sourceType}:${transaction.transactionId}`;
  }

  return transaction.accountId
    ? `${transaction.sourceType}:${transaction.accountId}:${transaction.transactionId}`
    : `${transaction.sourceType}:${transaction.transactionId}`;
}

export function buildProviderScopeByTransactionId(
  transactions: UnifiedTransaction[]
): Map<string, BillPaymentProviderScope> {
  return new Map(
    transactions.map(transaction => [
      buildBillPaymentProviderScopeKey(transaction),
      isItauProvider(transaction.bankName) ? "itau" : "other",
    ])
  );
}

export function countProviderScopedBillPayments(
  transactions: UnifiedTransaction[],
  providerScopeByTransactionId: Map<string, BillPaymentProviderScope>,
  providerScope: BillPaymentProviderScope
) {
  return transactions.filter(
    transaction =>
      providerScopeByTransactionId.get(
        buildBillPaymentProviderScopeKey(transaction)
      ) === providerScope && transaction.isBillPayment
  ).length;
}
