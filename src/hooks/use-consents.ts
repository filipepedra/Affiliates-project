import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { syncConsents, getConsents, revokeConsent } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

export function useConsents() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const getConsentsQuery = useQuery({
    queryKey: ["consents"],
    queryFn: getConsents,
  });

  const syncConsentsMutation = useMutation({
    mutationFn: (cpf: string) => syncConsents(cpf),
    onSuccess: ({ consents }) => {
      queryClient.setQueryData(["consents"], consents);
    },
    onError: (error: Error) => {
      toast({
        title: "Erro ao sincronizar consentimentos",
        description:
          error.message || "Ocorreu um erro ao sincronizar os consentimentos.",
        variant: "destructive",
      });
    },
  });

  const revokeConsentMutation = useMutation({
    mutationFn: (consentId: string) => revokeConsent(consentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["consents"] });
      toast({
        title: "Consentimento revogado com sucesso",
        description: "Você perderá acesso aos dados deste banco.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Erro ao revogar consentimento",
        description:
          error.message || "Ocorreu um erro ao revogar o consentimento.",
        variant: "destructive",
      });
    },
  });

  return {
    approvedConsents: getConsentsQuery.data?.filter(
      (consent) => consent.status === "AUTHORISED",
    ),
    restConsents: getConsentsQuery.data?.filter(
      (consent) => consent.status !== "AUTHORISED",
    ),
    consents: getConsentsQuery.data ?? [],
    isLoadingConsents: getConsentsQuery.isLoading,
    isFetchedConsents: getConsentsQuery.isFetched,
    errorConsents: getConsentsQuery.error,
    syncConsents: syncConsentsMutation.mutate,
    isSyncingConsents: syncConsentsMutation.isPending,
    syncConsentsError: syncConsentsMutation.error,
    revokeConsent: revokeConsentMutation.mutate,
    isRevokingConsent: revokeConsentMutation.isPending,
    revokeConsentError: revokeConsentMutation.error,
  };
}
