import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { syncCreditCards, getCreditCards } from "@/lib/api";
import { useState } from "react";
import { SerializedCreditCard } from "@/lib/serializers/credit-card";

export function useCreditCards(enabled = true) {
  const queryClient = useQueryClient();
  const [syncingCreditCards, setSyncingCreditCards] = useState<Set<string>>(
    new Set()
  );
  const [completedCreditCards, setCompletedCreditCards] = useState<Set<string>>(
    new Set()
  );

  const getCreditCardsQuery = useQuery({
    queryKey: ["credit-cards"],
    queryFn: getCreditCards,
    enabled,
  });

  const syncCreditCardsMutation = useMutation({
    mutationFn: async (consentId: string) => {
      // Wait for credit cards to be fetched if they haven't been yet
      if (!getCreditCardsQuery.isFetched) {
        await getCreditCardsQuery.refetch();
      }

      // Check if there are any credit cards with this consentId
      const existingCreditCards = getCreditCardsQuery.data?.filter(
        creditCard => creditCard.consentId === consentId
      );

      if (existingCreditCards && existingCreditCards.length > 0) {
        // If credit cards are already synced, return them
        return {
          creditCards: existingCreditCards,
          message: "Cartões de crédito já sincronizados",
          updatedCount: existingCreditCards.length,
          failedToUpdateCount: 0,
        };
      }

      return syncCreditCards(consentId);
    },
    onMutate: consentId => {
      setSyncingCreditCards(prev => new Set(prev).add(consentId));
      setCompletedCreditCards(prev => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
    },
    onSettled: (_, __, consentId) => {
      setSyncingCreditCards(prev => {
        const newSet = new Set(prev);
        newSet.delete(consentId);
        return newSet;
      });
      setCompletedCreditCards(prev => new Set(prev).add(consentId));
    },
    onSuccess: ({ creditCards: newCreditCards }) => {
      queryClient.setQueryData(
        ["credit-cards"],
        (oldData: SerializedCreditCard[] | undefined) => {
          if (!oldData) return newCreditCards;

          // Create a map of existing credit cards by creditCardAccountId for efficient lookup
          const existingCreditCardsMap = new Map(
            oldData.map(creditCard => [creditCard.id, creditCard])
          );

          // Update or add new credit cards
          newCreditCards.forEach(creditCard => {
            existingCreditCardsMap.set(creditCard.id, creditCard);
          });

          return Array.from(existingCreditCardsMap.values());
        }
      );
    },
    onError: (error: Error) => {
      console.error("Erro ao sincronizar cartões de crédito", error);
    },
  });

  return {
    creditCards: getCreditCardsQuery.data ?? [],
    isLoadingCreditCards: getCreditCardsQuery.isLoading,
    isFetchedCreditCards: getCreditCardsQuery.isFetched,
    errorCreditCards: getCreditCardsQuery.error,
    syncCreditCards: syncCreditCardsMutation.mutate,
    syncCreditCardsAsync: syncCreditCardsMutation.mutateAsync,
    isSyncingCreditCards: syncingCreditCards.size > 0,
    syncingCreditCards,
    completedCreditCards,
    syncCreditCardsError: syncCreditCardsMutation.error,
  };
}
