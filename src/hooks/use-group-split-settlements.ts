import { useQuery } from "@tanstack/react-query";
import { getGroupSplitSettlements } from "@/lib/api";
import type { SerializedSplitSettlement } from "@/lib/serializers";

export function useGroupSplitSettlements(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["group-split-settlements", groupId],
    queryFn: () => getGroupSplitSettlements(groupId as string),
    enabled: Boolean(groupId),
    staleTime: 60_000,
  });

  return {
    settlements: (query.data ?? []) as SerializedSplitSettlement[],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
