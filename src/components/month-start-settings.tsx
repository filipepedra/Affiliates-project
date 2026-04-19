"use client";

import { useState, useEffect, useCallback, useLayoutEffect } from "react";
import { MonthStartDayPicker } from "@/components/month-start-day-picker";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SerializedUser } from "@/lib/serializers";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import type { DrawerSaveState } from "@/components/ui/drawer";

interface MonthStartSettingsProps {
  onClose?: () => void;
  showSaveButton?: boolean;
  onSaveStateChange?: (state: DrawerSaveState) => void;
}

export function MonthStartSettings({
  onClose,
  showSaveButton = true,
  onSaveStateChange,
}: MonthStartSettingsProps) {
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
    onSuccess: updatedUser => {
      queryClient.setQueryData(["user"], updatedUser);
      queryClient.invalidateQueries({ queryKey: ["unified-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["home-financial-summary"] });
      toast({
        variant: "success",
        description: "Configuração salva com sucesso!",
      });
      onClose?.();
    },
    onError: error => {
      toast({
        variant: "destructive",
        description:
          error instanceof Error
            ? error.message
            : "Erro ao salvar configuração",
      });
    },
  });
  const isSaving = updateMutation.isPending;
  const mutateMonthStartDay = updateMutation.mutate;

  const handleSave = useCallback(() => {
    mutateMonthStartDay(selectedDay);
  }, [mutateMonthStartDay, selectedDay]);

  useLayoutEffect(() => {
    onSaveStateChange?.({
      onSave: handleSave,
      disabled: isSaving || selectedDay === user?.monthStartDay,
      loading: isSaving,
    });
  }, [
    handleSave,
    isSaving,
    onSaveStateChange,
    selectedDay,
    user?.monthStartDay,
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-4 pt-0">
        <div>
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

        {showSaveButton ? (
          <div>
            <Button
              onClick={handleSave}
              disabled={isSaving || selectedDay === user?.monthStartDay}
              className="w-full"
            >
              {isSaving ? "Salvando..." : "Salvar configuração"}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
