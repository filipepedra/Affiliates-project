import { useMemo } from "react";
import axios from "axios";
import { createCategoryTransactionsHook } from "./unified-transactions-shared";
import type { QueryControlOptions } from "./unified-transactions-shared";
import { useUnifiedTransactions } from "./use-unified-transactions";
import { useCurrentUser } from "./use-current-user";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";

export interface CategoryTransaction {
  id: string;
  transactionName: string;
  amount: number;
  // Data de competência (billPostDate para parcelas ou transactionDate para demais)
  dateTime: Date | string;
  // Timestamp bruto da compra/autorização; só vem quando a rota fornece esse campo
  transactionDateTime?: Date | string | null;
  category: string | null;
  creditDebitType: string;
  sourceType?: string;
  isManual?: boolean;
  manualTransactionId?: string;
}

export function normalizeCategoryTransaction(
  transaction: unknown
): CategoryTransaction {
  const record = transaction as Record<string, unknown>;

  const rawName = (record.transactionName ?? record.name) as string | undefined;

  const rawDateTime = record.dateTime as Date | string | undefined;
  const rawTransactionDateTime = record.transactionDateTime as
    | Date
    | string
    | undefined;

  return {
    id: String(record.id ?? ""),
    transactionName: rawName && rawName.length > 0 ? rawName : "Transação",
    amount: Number(record.amount ?? 0),
    dateTime:
      rawDateTime ??
      (() => {
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            "normalizeCategoryTransaction: missing dateTime in payload"
          );
        }
        throw new Error("dateTime ausente no payload da transação");
      })(),
    transactionDateTime: rawTransactionDateTime ?? null,
    category:
      typeof record.category === "string" || record.category === null
        ? normalizeCategoryForDisplay(record.category as string | null)
        : normalizeCategoryForDisplay(null),
    creditDebitType: String(record.creditDebitType ?? ""),
    sourceType:
      typeof record.sourceType === "string" ? record.sourceType : undefined,
    isManual:
      typeof record.isManual === "boolean" ? record.isManual : undefined,
    manualTransactionId:
      typeof record.manualTransactionId === "string"
        ? record.manualTransactionId
        : undefined,
  };
}

interface CategoryTransactionsResponse {
  success: boolean;
  data: {
    transactions: CategoryTransaction[];
    totalTransactions: number;
  };
  error?: string;
}

// Export a wrapper that adds getMonthStartDay
export function useCategoryTransactions(
  type: "expenses" | "income",
  monthIndex: number,
  categoryName: string | null,
  options?: QueryControlOptions
) {
  const { user } = useCurrentUser();
  const normalizedCategoryName = categoryName
    ? normalizeCategoryForDisplay(categoryName)
    : null;

  // Create hook with getMonthStartDay using useMemo to avoid recreating on every render
  const hookWithMonthStart = useMemo(
    () =>
      createCategoryTransactionsHook<CategoryTransaction>({
        useAggregatedHook: useUnifiedTransactions,
        buildQueryKey: ({ creditDebitType, categoryName }) => [
          "category-transactions",
          creditDebitType,
          categoryName ?? "",
        ],
        fetcher: async ({ creditDebitType, categoryName }) => {
          const excludeSettlementsQuery =
            creditDebitType === "DEBITO"
              ? "&excludeRegisteredSettlements=1"
              : "";
          const response = await axios.get<CategoryTransactionsResponse>(
            `/api/unified-transactions?type=${creditDebitType}&category=${encodeURIComponent(categoryName)}${excludeSettlementsQuery}`
          );

          if (!response.data.success) {
            throw new Error(response.data.error || "Erro ao buscar transações");
          }

          return response.data.data.transactions.map(
            normalizeCategoryTransaction
          );
        },
        getTransactionDate: transaction => transaction.dateTime,
        getMonthStartDay: () => user?.monthStartDay || 1,
      }),
    [user?.monthStartDay]
  );

  return hookWithMonthStart(type, monthIndex, normalizedCategoryName, options);
}
