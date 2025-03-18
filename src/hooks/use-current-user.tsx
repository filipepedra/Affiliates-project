import { useQuery } from "@tanstack/react-query";
import { getCurrentUser } from "@/lib/api";
import type { User } from "@prisma/client";

type CurrentUser = User & { cpfNumbers: string };

export function useCurrentUser() {
  const {
    data: user,
    isLoading,
    error,
  } = useQuery<User>({
    queryKey: ["user"],
    queryFn: getCurrentUser,
  });

  return {
    user: { ...user, cpfNumbers: user?.cpf?.replace(/\D/g, "") } as CurrentUser,
    isLoading,
    error,
  };
}
