import { useQuery } from "@tanstack/react-query";
import { getGroup } from "@/lib/api";

export function useGroup(groupId: string | undefined) {
  const query = useQuery({
    queryKey: ["group", groupId],
    queryFn: () => {
      if (!groupId) {
        throw new Error("Grupo inválido");
      }
      return getGroup(groupId);
    },
    enabled: Boolean(groupId),
  });

  return {
    group: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
