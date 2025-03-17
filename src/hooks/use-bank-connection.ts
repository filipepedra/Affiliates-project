import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createJourney } from "@/open-finance/api";
import { useToast } from "@/hooks/use-toast";
import { completeConnection, type ConnectionCallbackData } from "@/lib/api";

export function useBankConnection() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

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
    mutationFn: async ({ consentId }: ConnectionCallbackData) => {
      return await completeConnection({ consentId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user"] });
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
