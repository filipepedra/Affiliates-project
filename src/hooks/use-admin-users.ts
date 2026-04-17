import { useQuery } from "@tanstack/react-query";
import { getAdminUsers } from "@/lib/api";
import { SerializedAdminUser } from "@/lib/serializers";

interface UseAdminUsersOptions {
  enabled?: boolean;
  limit?: number;
  search?: string;
  userId?: string;
}

export function useAdminUsers(options: UseAdminUsersOptions = {}) {
  const { enabled = true, limit, search, userId } = options;

  const query = useQuery<{ users: SerializedAdminUser[] }, Error>({
    queryKey: ["admin", "users", search ?? "", userId ?? "", limit],
    enabled,
    queryFn: async () => {
      const users = await getAdminUsers({
        search,
        limit,
        userId,
      });

      return { users };
    },
  });

  return {
    users: query.data?.users ?? [],
    isLoading: query.isLoading,
    isFetched: query.isFetched,
    error: query.error,
    refetch: query.refetch,
  };
}
