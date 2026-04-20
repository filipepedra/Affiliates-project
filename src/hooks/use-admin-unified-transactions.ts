import {
  getAdminUnifiedTransactionsSummary,
  getAdminUnifiedTransactionsList,
} from "@/lib/api";
import {
  createStatementTransactionsHook,
  createUnifiedTransactionsHooks,
  CreditCardStatementTransactionsHookResult,
  EMPTY_UNIFIED_TRANSACTIONS_SUMMARY,
  UnifiedTransactionData,
} from "./unified-transactions-shared";
import { CREDIT_CARD_STATEMENT_PAGE_SIZE } from "@/lib/unified-transactions-constants";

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

const useAdminStatementTransactionsBase = createStatementTransactionsHook({
  buildQueryKey: ({ cardIdsKey, userId, limit }) => [
    "admin",
    "credit-card-statement-transactions",
    userId ?? "",
    cardIdsKey,
    limit,
  ],
  fetcher: async ({
    cardIds,
    userId,
    limit,
    cursor,
    knownTotalTransactions,
  }) => {
    if (!userId) {
      throw new Error("Cartão inválido");
    }

    return getAdminUnifiedTransactionsList({
      userId,
      creditCardAccountIds: cardIds,
      statementMode: true,
      skipTotalCount: true,
      limit,
      cursor,
      knownTotalTransactions,
    });
  },
  getEnabled: ({ cardIds, userId }) => cardIds.length > 0 && Boolean(userId),
});

export function useAdminCreditCardStatementTransactions(
  cardIds: string[],
  userId?: string,
  options?: {
    enabled?: boolean;
    limit?: number;
  }
): CreditCardStatementTransactionsHookResult {
  return useAdminStatementTransactionsBase(cardIds, userId, {
    enabled: options?.enabled,
    limit: options?.limit ?? CREDIT_CARD_STATEMENT_PAGE_SIZE,
  });
}
