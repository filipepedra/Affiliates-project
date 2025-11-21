import { useQuery } from "@tanstack/react-query";
import { getAdminUsers } from "@/lib/api";
import type { SerializedUser } from "@/lib/serializers";

export function useAdminUsers(limit = 50) {
  const query = useQuery<SerializedUser[], Error>({
    queryKey: ["admin", "users", limit],
    queryFn: () => getAdminUsers({ limit }),
    staleTime: 5 * 60 * 1000,
  });

  return {
    users: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
