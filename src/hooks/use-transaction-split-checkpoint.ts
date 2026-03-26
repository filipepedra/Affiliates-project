import { useQuery } from "@tanstack/react-query";
import {
  getTransactionSplitCheckpoint,
  type TransactionSplitCheckpointData,
} from "@/lib/api";

const EMPTY_CHECKPOINT: TransactionSplitCheckpointData = {
  latestCheckpointAt: null,
  historicalSplitCount: 0,
  checkpoints: [],
};

export function useTransactionSplitCheckpoint(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["transaction-split-checkpoint", groupId],
    queryFn: () => getTransactionSplitCheckpoint(groupId as string),
    enabled: Boolean(groupId),
    staleTime: 30_000,
  });

  return {
    checkpoint: query.data ?? EMPTY_CHECKPOINT,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
