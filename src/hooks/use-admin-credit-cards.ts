import { useQuery } from "@tanstack/react-query";
import { getAdminCreditCards } from "@/lib/api";
import { SerializedCreditCard } from "@/lib/serializers";

export function useAdminCreditCards(userId?: string) {
  const query = useQuery<{ creditCards: SerializedCreditCard[] }, Error>({
    queryKey: ["admin", "credit-cards", userId ?? ""],
    queryFn: async () => {
      if (!userId) {
        return { creditCards: [] };
      }

      const creditCards = await getAdminCreditCards({ userId });
      return { creditCards };
    },
    enabled: !!userId,
  });

  return {
    creditCards: query.data?.creditCards ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
