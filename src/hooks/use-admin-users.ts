import { useQuery } from "@tanstack/react-query";
import { getAdminUsers } from "@/lib/api";
import { SerializedUser } from "@/lib/serializers";

export function useAdminUsers(search?: string) {
  const query = useQuery<{ users: SerializedUser[] }, Error>({
    queryKey: ["admin", "users", search ?? ""],
    queryFn: async () => {
      const users = await getAdminUsers({
        search,
        limit: 50,
      });

      return { users };
    },
  });

  return {
    users: query.data?.users ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
