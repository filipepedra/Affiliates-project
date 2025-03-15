import { useMutation } from "@tanstack/react-query";
import { createJourney } from "@/open-finance/api";
import { useToast } from "@/hooks/use-toast";
import { useRouter } from "next/navigation";
import axios from "axios";

interface CallbackParams {
  bankId: string;
  consentId: string;
}

export function useBankConnection() {
  const { toast } = useToast();
  const router = useRouter();

  const connectMutation = useMutation({
    mutationFn: (cpf: string) => createJourney(cpf),
    onSuccess: (data: { url: string }) => {
      if (data.url) {
        window.location.href = data.url;
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Erro ao conectar banco",
        description:
          error.message || "Ocorreu um erro ao iniciar a conexão com o banco.",
        variant: "destructive",
      });
    },
  });

  const callbackMutation = useMutation({
    mutationFn: async ({ bankId, consentId }: CallbackParams) => {
      const { data } = await axios.post("/api/connection/success", {
        bankId,
        consentId,
      });
      return data;
    },
    onSuccess: (data) => {
      toast({
        title: "Banco conectado com sucesso!",
        description: "Redirecionando para o dashboard...",
      });
      setTimeout(() => {
        router.push("/");
      }, 2000);
    },
    onError: (error: Error) => {
      toast({
        title: "Erro ao conectar banco",
        description:
          error.message ||
          "Ocorreu um erro ao finalizar a conexão com o banco.",
        variant: "destructive",
      });
    },
  });

  return {
    connectBank: connectMutation.mutate,
    isConnecting: connectMutation.isPending,
    connectError: connectMutation.error,
    completeConnection: callbackMutation.mutate,
    isCompleting: callbackMutation.isPending,
    completeError: callbackMutation.error,
  };
}
