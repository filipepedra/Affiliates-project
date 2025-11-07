"use client";

import { useState, useEffect } from "react";
import { MonthStartDayPicker } from "@/components/month-start-day-picker";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SerializedUser } from "@/lib/serializers";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function MonthStartSettings() {
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const [selectedDay, setSelectedDay] = useState(user?.monthStartDay || 1);

  useEffect(() => {
    if (user?.monthStartDay) {
      setSelectedDay(user.monthStartDay);
    }
  }, [user?.monthStartDay]);

  const updateMutation = useMutation({
    mutationFn: async (monthStartDay: number) => {
      const response = await api.patch<SerializedUser>("/users", {
        monthStartDay,
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user"] });
      queryClient.invalidateQueries({ queryKey: ["unified-transactions"] });
      toast.success("Configuração salva com sucesso!");
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : "Erro ao salvar configuração"
      );
    },
  });

  const handleSave = () => {
    updateMutation.mutate(selectedDay);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="space-y-4">
        <div>
          <label className="text-sm font-medium mb-2 block">
            Dia de início do mês
          </label>
          <MonthStartDayPicker
            value={selectedDay}
            onChange={setSelectedDay}
            trigger={
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
              >
                Dia {String(selectedDay).padStart(2, "0")}
              </Button>
            }
          />
        </div>

        <div className="pt-4 border-t">
          <p className="text-xs text-muted-foreground mb-4">
            Dia atual: <span className="font-semibold">{String(selectedDay).padStart(2, "0")}</span>
          </p>
          <Button
            onClick={handleSave}
            disabled={updateMutation.isPending || selectedDay === user?.monthStartDay}
            className="w-full"
          >
            {updateMutation.isPending ? "Salvando..." : "Salvar configuração"}
          </Button>
        </div>
      </div>
    </div>
  );
}

