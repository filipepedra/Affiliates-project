import { useQuery } from "@tanstack/react-query";
import { getGroups } from "@/lib/api";

export function useGroups() {
  const query = useQuery({
    queryKey: ["groups"],
    queryFn: getGroups,
  });

  return {
    groups: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
