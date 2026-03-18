import { useMutation, useQueryClient } from "@tanstack/react-query";
import { removeGroupMember } from "@/lib/api";

export function useLeaveGroup() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: removeGroupMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      queryClient.invalidateQueries({ queryKey: ["group"] });
    },
  });

  return {
    leaveGroup: mutation.mutateAsync,
    isLoading: mutation.isPending,
    error: mutation.error,
  };
}
