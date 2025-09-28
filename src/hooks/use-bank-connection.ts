import { useMutation } from "@tanstack/react-query";
import { createConsentDirectly } from "@/open-finance/api";
import { toast } from "sonner";

export interface ConnectBankParams {
  cpf: string;
  institution: {
    value: string; // AuthorisationServerId
    label: string;
    logo?: string;
    description?: string;
    originalId?: string; // ID original da instituição
  };
  permissions: string[];
}

export function useBankConnection() {
  const connectMutation = useMutation({
    mutationFn: (params: ConnectBankParams) =>
      createConsentDirectly(
        params.cpf,
        params.institution.value,
        params.permissions
      ),
    onSuccess: (data: { authorizationUrl: string }) => {
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      }
    },
    onError: (error: Error) => {
      toast.error(
        error.message || "Ocorreu um erro ao iniciar a conexão com o banco."
      );
    },
  });

  return {
    connectBank: connectMutation.mutate,
    isConnecting: connectMutation.isPending,
    connectError: connectMutation.error,
  };
}
