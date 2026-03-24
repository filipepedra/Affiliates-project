import { useQuery } from "@tanstack/react-query";
import { getEligibleSplitSettlementPix } from "@/lib/api";

export function useEligibleSplitSettlementPix(
  groupId: string | undefined,
  enabled: boolean = true
) {
  const query = useQuery({
    queryKey: ["eligible-split-settlement-pix", groupId],
    queryFn: () => getEligibleSplitSettlementPix(groupId as string),
    enabled: Boolean(groupId) && enabled,
    staleTime: 30_000,
  });

  return {
    transactions: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
