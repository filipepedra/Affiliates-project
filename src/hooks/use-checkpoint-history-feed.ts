import { useQuery } from "@tanstack/react-query";
import { getGroupSplitSettlements, getTransactionSplits } from "@/lib/api";
import type {
  SerializedSplitSettlement,
  TransactionSplit,
} from "@/lib/expense-splitting/types";

async function getAllTransactionSplitsHistoryForRange(
  groupId: string,
  historyEndAt: string,
  historyStartAfter?: string
): Promise<TransactionSplit[]> {
  const splits: TransactionSplit[] = [];
  let cursor: string | undefined;
  let hasMore = true;

  while (hasMore) {
    const response = await getTransactionSplits(groupId, {
      view: "history",
      limit: 100,
      cursor,
      historyEndAt,
      historyStartAfter,
    });

    splits.push(...response.data);
    hasMore = response.pagination.hasMore;
    cursor = response.pagination.nextCursor ?? undefined;
  }

  return splits;
}

export function useCheckpointHistoryFeed(
  groupId: string | undefined,
  options: {
    historyEndAt: string;
    historyStartAfter?: string;
    enabled?: boolean;
  }
) {
  const query = useQuery({
    queryKey: [
      "checkpoint-history-feed",
      groupId,
      options.historyEndAt,
      options.historyStartAfter ?? null,
    ],
    queryFn: async () => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }

      const [splits, settlements] = await Promise.all([
        getAllTransactionSplitsHistoryForRange(
          groupId,
          options.historyEndAt,
          options.historyStartAfter
        ),
        getGroupSplitSettlements(groupId, {
          view: "history",
          historyEndAt: options.historyEndAt,
          historyStartAfter: options.historyStartAfter,
        }),
      ]);

      return {
        splits,
        settlements: settlements as SerializedSplitSettlement[],
      };
    },
    enabled: Boolean(groupId) && (options.enabled ?? true),
  });

  return {
    splits: query.data?.splits ?? [],
    settlements: query.data?.settlements ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
