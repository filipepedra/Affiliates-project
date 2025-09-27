import { useQuery } from "@tanstack/react-query";
import { getAvailableInstitutions } from "@/open-finance/api";

export function useInstitutions() {
  return useQuery({
    queryKey: ["institutions"],
    queryFn: getAvailableInstitutions,
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  });
}
