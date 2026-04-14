import { useQuery } from "@tanstack/react-query";
import {
  getTransactionSplitBalances,
  type TransactionSplitsBalancesData,
} from "@/lib/api";

const EMPTY_BALANCES: TransactionSplitsBalancesData = {
  transfers: [],
  currentUserPayableTransfers: [],
  currentUserBalanceView: {
    youOweTotalCents: 0,
    owedToYouTotalCents: 0,
    youOwe: [],
    owedToYou: [],
    isSettledForCurrentUser: true,
  },
};

export function useTransactionSplitBalances(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["transaction-splits-balances", groupId],
    queryFn: () => getTransactionSplitBalances(groupId as string),
    enabled: Boolean(groupId),
    staleTime: 60_000,
  });

  return {
    balances: query.data ?? EMPTY_BALANCES,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
