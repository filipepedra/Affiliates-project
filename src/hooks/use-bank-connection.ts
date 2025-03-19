import { useMutation } from "@tanstack/react-query";
import { createJourney } from "@/open-finance/api";
import { useToast } from "@/hooks/use-toast";

export function useBankConnection() {
  const { toast } = useToast();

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

  return {
    connectBank: connectMutation.mutate,
    isConnecting: connectMutation.isPending,
    connectError: connectMutation.error,
  };
}
