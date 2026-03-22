import { useMutation } from "@tanstack/react-query";
import {
  generateSplitGroupPixCode,
  type GenerateSplitGroupPixCodeRequest,
} from "@/lib/api";

export function useGenerateSplitGroupPixCode() {
  const mutation = useMutation({
    mutationFn: (payload: GenerateSplitGroupPixCodeRequest) =>
      generateSplitGroupPixCode(payload),
  });

  return {
    generateSplitGroupPixCode: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
