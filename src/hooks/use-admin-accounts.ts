import { useQuery } from "@tanstack/react-query";
import { getAdminAccounts } from "@/lib/api";
import { SerializedAccount } from "@/lib/serializers";

export function useAdminAccounts(userId?: string) {
  const query = useQuery<{ accounts: SerializedAccount[] }, Error>({
    queryKey: ["admin", "accounts", userId ?? ""],
    queryFn: async () => {
      if (!userId) {
        return { accounts: [] };
      }

      const accounts = await getAdminAccounts({ userId });
      return { accounts };
    },
    enabled: !!userId,
  });

  return {
    accounts: query.data?.accounts ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
