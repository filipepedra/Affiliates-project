import { useQuery } from "@tanstack/react-query";
import { getConsentList } from "@/open-finance/api";
import type { Consent } from "@/open-finance/api";

export function useConsents(cpf?: string) {
  const { data, isLoading, error } = useQuery<Consent[], Error>({
    queryKey: ["consents", cpf],
    queryFn: () => getConsentList(cpf ?? ""),
    enabled: !!cpf,
  });

  return {
    approvedConsents: data?.filter(
      (consent) => consent.status === "AUTHORISED",
    ),
    consents: data,
    isLoading,
    error,
  };
}
