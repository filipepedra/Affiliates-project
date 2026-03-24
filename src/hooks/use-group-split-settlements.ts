import { useQuery } from "@tanstack/react-query";
import { getGroupSplitSettlements } from "@/lib/api";
import type { SerializedSplitSettlement } from "@/lib/serializers";

export function useGroupSplitSettlements(groupId: string | undefined) {
  return useGroupSplitSettlementsWithOptions(groupId);
}

export function useGroupSplitSettlementsWithOptions(
  groupId: string | undefined,
  options?: {
    view?: "active" | "history";
    historyEndAt?: string;
    historyStartAfter?: string;
    enabled?: boolean;
  }
) {
  const query = useQuery({
    queryKey: [
      "group-split-settlements",
      groupId,
      options?.view ?? "active",
      options?.historyEndAt ?? null,
      options?.historyStartAfter ?? null,
    ],
    queryFn: () =>
      getGroupSplitSettlements(groupId as string, {
        view: options?.view,
        historyEndAt: options?.historyEndAt,
        historyStartAfter: options?.historyStartAfter,
      }),
    enabled: Boolean(groupId) && (options?.enabled ?? true),
    staleTime: 60_000,
  });

  return {
    settlements: (query.data ?? []) as SerializedSplitSettlement[],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
