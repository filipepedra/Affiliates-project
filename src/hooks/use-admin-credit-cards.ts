import { useQuery } from "@tanstack/react-query";
import { getAdminCreditCards } from "@/lib/api";
import { SerializedCreditCard } from "@/lib/serializers";

export function useAdminCreditCards(userId?: string) {
  const query = useQuery<SerializedCreditCard[], Error>({
    queryKey: ["admin", "credit-cards", userId ?? ""],
    queryFn: async () => {
      if (!userId) {
        return [];
      }

      const creditCards = await getAdminCreditCards({ userId });
      return creditCards;
    },
    enabled: !!userId,
  });

  return {
    creditCards: query.data ?? [],
    isLoadingCreditCards: query.isLoading,
    isFetchedCreditCards: query.isFetched,
    errorCreditCards: query.error,
  };
}
