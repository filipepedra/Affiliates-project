import { useQuery } from "@tanstack/react-query";
import { getAdminBannerUsers } from "@/lib/api";
import { AdminBannerUserRecord } from "@/lib/admin/banner-users";

export function useAdminBannerUsers(limit?: number) {
  const query = useQuery<AdminBannerUserRecord[], Error>({
    queryKey: ["admin", "banner-users", limit ?? ""],
    queryFn: () => getAdminBannerUsers({ limit }),
  });

  return {
    records: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
