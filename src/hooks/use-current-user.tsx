import { useQuery } from "@tanstack/react-query";
import { getCurrentUser } from "@/lib/api";

export function useCurrentUser() {
  const userQuery = useQuery({
    queryKey: ["user"],
    queryFn: getCurrentUser,
  });

  return {
    user: userQuery.data,
    ...userQuery,
  };
}
