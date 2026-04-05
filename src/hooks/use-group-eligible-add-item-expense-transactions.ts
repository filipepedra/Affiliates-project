import { useQuery } from "@tanstack/react-query";
import { getGroupEligibleAddItemExpenseTransactions } from "@/lib/api";

export function useGroupEligibleAddItemExpenseTransactions(
  groupId: string | undefined,
  days: number = 90,
  enabled: boolean = true,
  options?: {
    includeInstallments?: boolean;
    excludeInternalGroupTransfers?: boolean;
  }
) {
  const query = useQuery({
    queryKey: [
      "group-eligible-add-item-expense-transactions",
      groupId,
      days,
      options?.includeInstallments ?? true,
      options?.excludeInternalGroupTransfers ?? false,
    ],
    queryFn: () =>
      getGroupEligibleAddItemExpenseTransactions(
        groupId as string,
        days,
        options
      ),
    enabled: Boolean(groupId) && enabled,
    staleTime: 5 * 60 * 1000,
  });

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
