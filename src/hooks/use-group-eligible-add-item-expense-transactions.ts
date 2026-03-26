import { useQuery } from "@tanstack/react-query";
import { getGroupEligibleAddItemExpenseTransactions } from "@/lib/api";

export function useGroupEligibleAddItemExpenseTransactions(
  groupId: string | undefined,
  days: number = 90,
  enabled: boolean = true
) {
  const query = useQuery({
    queryKey: ["group-eligible-add-item-expense-transactions", groupId, days],
    queryFn: () =>
      getGroupEligibleAddItemExpenseTransactions(groupId as string, days),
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
