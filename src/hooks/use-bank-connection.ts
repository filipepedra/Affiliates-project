import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import axios from "axios";
import { redirectToOpenFinance } from "./bank-connection-redirect";

type CreateConsentResponse = {
  authorizationUrl: string;
  id: string;
};

const createConsentDirectly = async (
  cpf: string,
  brandId: string,
  permissions: string[],
  expirationDateTime?: string | null
): Promise<CreateConsentResponse> => {
  // Call server-side API route that handles the consent creation
  // Server-side credentials and token management are never exposed to client
  const response = await axios.post<CreateConsentResponse>(
    "/api/consents/create",
    {
      cpf,
      brandId,
      permissions,
      expirationDateTime,
    }
  );
  return response.data;
};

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
  expirationDateTime?: string | null; // RFC3339 / ISO-8601 em UTC
}

export function useBankConnection() {
  const connectMutation = useMutation({
    mutationFn: (params: ConnectBankParams) =>
      createConsentDirectly(
        params.cpf,
        params.institution.value,
        params.permissions,
        params.expirationDateTime
      ),
    onSuccess: (data: { authorizationUrl: string }) => {
      if (data.authorizationUrl) {
        redirectToOpenFinance(data.authorizationUrl);
      }
    },
    onError: () => {
      toast.error(
        "A conexão com a instituição escolhida está temporariamente indisponível, tente novamente mais tarde."
      );
    },
  });

  return {
    connectBank: connectMutation.mutate,
    isConnecting: connectMutation.isPending,
    connectError: connectMutation.error,
  };
}
