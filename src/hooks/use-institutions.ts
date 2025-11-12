import { useQuery } from "@tanstack/react-query";
import { getInstitutions } from "@/lib/api";

export function useInstitutions() {
  return useQuery({
    queryKey: ["institutions"],
    queryFn: getInstitutions,
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  });
}
