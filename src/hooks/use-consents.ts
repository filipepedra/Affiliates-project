import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Consent } from "@prisma/client";
import { syncConsents, getConsents } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

export function useConsents() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const getConsentsQuery = useQuery<Consent[]>({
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

  return {
    approvedConsents: getConsentsQuery.data?.filter(
      (consent) => consent.status === "AUTHORISED",
    ),
    consents: getConsentsQuery.data ?? [],
    isLoading: getConsentsQuery.isLoading,
    error: getConsentsQuery.error,
    syncConsents: syncConsentsMutation.mutate,
    isSyncingConsents: syncConsentsMutation.isPending,
    syncConsentsError: syncConsentsMutation.error,
  };
}
