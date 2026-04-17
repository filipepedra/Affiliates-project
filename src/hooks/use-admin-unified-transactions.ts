import { getAdminUnifiedTransactionsSummary } from "@/lib/api";
import {
  createUnifiedTransactionsHooks,
  EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  UnifiedTransactionData,
} from "./unified-transactions-shared";

const {
  useUnifiedTransactions: baseUseAdminUnifiedTransactions,
  useUnifiedTransactionsForMonth: baseUseAdminUnifiedTransactionsForMonth,
} = createUnifiedTransactionsHooks({
  buildQueryKey: ({ creditDebitType, userId }) => [
    "admin",
    "unified-transactions",
    creditDebitType,
    creditDebitType === "DEBITO" ? "exclude-registered-settlements" : "all",
    userId ?? "",
  ],
  getEnabled: ({ userId }) => !!userId,
  getPlaceholderData: () => EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  fetcher: async ({
    creditDebitType,
    userId,
  }): Promise<UnifiedTransactionData> => {
    if (!userId) {
      return EMPTY_UNIFIED_TRANSACTIONS_SUMMARY;
    }

    const summary = await getAdminUnifiedTransactionsSummary({
      userId,
      type: creditDebitType,
      excludeRegisteredSettlements: creditDebitType === "DEBITO",
    });

    return summary;
  },
});

export const useAdminUnifiedTransactions = baseUseAdminUnifiedTransactions;

export const useAdminUnifiedTransactionsForMonth =
  baseUseAdminUnifiedTransactionsForMonth;
