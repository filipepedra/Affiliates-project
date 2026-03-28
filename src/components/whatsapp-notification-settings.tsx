"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getNotificationSettings, updateNotificationSettings } from "@/lib/api";
import type { SerializedNotificationSettings } from "@/lib/serializers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";

function getEffectiveSourceLabel(
  source: SerializedNotificationSettings["effectivePhone"]["source"]
) {
  if (source === "CLERK") {
    return "Celular detectado na sua conta";
  }

  if (source === "USER_INPUT") {
    return "Celular de fallback salvo no app";
  }

  return "Nenhum celular ativo";
}

interface WhatsAppNotificationSettingsProps {
  showSaveButton?: boolean;
  onSaveStateChange?: (state: {
    onSave: () => void;
    disabled: boolean;
    loading: boolean;
  }) => void;
}

export function WhatsAppNotificationSettings({
  showSaveButton = true,
  onSaveStateChange,
}: WhatsAppNotificationSettingsProps) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["notification-settings"],
    queryFn: getNotificationSettings,
  });
  const [fallbackPhone, setFallbackPhone] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) {
      return;
    }

    setFallbackPhone(settingsQuery.data.fallbackPhone.e164 ?? "");
    setWhatsappOptIn(settingsQuery.data.whatsappOptIn);
    setFieldError(null);
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: updateNotificationSettings,
    onSuccess: updatedSettings => {
      queryClient.setQueryData(["notification-settings"], updatedSettings);
      toast({
        variant: "success",
        description: "Configuração salva com sucesso!",
      });
    },
    onError: error => {
      const message =
        error instanceof Error ? error.message : "Erro ao salvar configuracao";

      setFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
    },
  });
  const isSaving = saveMutation.isPending;
  const mutateNotificationSettings = saveMutation.mutate;

  const trimmedFallbackPhone = fallbackPhone.trim();
  const persistedFallbackPhone = settingsQuery.data?.fallbackPhone.e164 ?? "";
  const isDirty =
    Boolean(settingsQuery.data) &&
    (trimmedFallbackPhone !== persistedFallbackPhone ||
      whatsappOptIn !== settingsQuery.data?.whatsappOptIn);

  const helperText = useMemo(() => {
    if (!settingsQuery.data) {
      return null;
    }

    if (
      settingsQuery.data.detectedPhone.e164 &&
      settingsQuery.data.fallbackPhone.e164
    ) {
      return "Usaremos primeiro o celular detectado na sua conta.";
    }

    if (!settingsQuery.data.hasValidPhone) {
      return settingsQuery.data.toggleDisabledReason;
    }

    return "Usaremos este numero quando nao houver um celular valido na sua conta.";
  }, [settingsQuery.data]);

  const handleSave = useCallback(() => {
    if (!settingsQuery.data || isSaving) {
      return;
    }

    setFieldError(null);

    mutateNotificationSettings({
      fallbackPhone:
        trimmedFallbackPhone.length > 0 ? trimmedFallbackPhone : null,
      whatsappOptIn,
    });
  }, [
    isSaving,
    mutateNotificationSettings,
    settingsQuery.data,
    trimmedFallbackPhone,
    whatsappOptIn,
  ]);

  useEffect(() => {
    onSaveStateChange?.({
      onSave: handleSave,
      disabled: !isDirty || isSaving,
      loading: isSaving,
    });
  }, [handleSave, isDirty, isSaving, onSaveStateChange]);

  if (settingsQuery.isLoading && !settingsQuery.data) {
    return (
      <div className="pb-9 pt-2 text-sm text-muted-foreground">
        Carregando...
      </div>
    );
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <div className="pb-9 pt-2 text-sm text-muted-foreground">
        Nao foi possivel carregar as configuracoes.
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-9">
      <div className="space-y-2">
        <p className="text-sm font-medium">WhatsApp</p>
        <p className="text-sm text-muted-foreground">
          {getEffectiveSourceLabel(settingsQuery.data.effectivePhone.source)}
        </p>
      </div>

      <div className="space-y-3 rounded-lg border p-4">
        <div className="space-y-1">
          <p className="text-sm font-medium">Celular ativo</p>
          <p className="text-sm text-muted-foreground">
            {settingsQuery.data.effectivePhone.display ??
              "Nenhum celular valido"}
          </p>
        </div>

        {settingsQuery.data.detectedPhone.display ? (
          <div className="space-y-1">
            <p className="text-sm font-medium">Celular detectado</p>
            <p className="text-sm text-muted-foreground">
              {settingsQuery.data.detectedPhone.display}
            </p>
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="notification-fallback-phone">Celular de fallback</Label>
        <Input
          id="notification-fallback-phone"
          value={fallbackPhone}
          onChange={event => setFallbackPhone(event.target.value)}
          placeholder="+55 11 99999-9999"
          disabled={isSaving}
        />
        <p className="text-sm text-muted-foreground">{helperText}</p>
        {fieldError ? (
          <p className="text-sm text-destructive" role="alert">
            {fieldError}
          </p>
        ) : null}
      </div>

      <div className="flex items-start gap-3 rounded-lg border p-4">
        <Checkbox
          id="notification-whatsapp-opt-in"
          checked={whatsappOptIn}
          onCheckedChange={checked => setWhatsappOptIn(Boolean(checked))}
          disabled={!settingsQuery.data.hasValidPhone || isSaving}
          aria-label="Receber notificacoes no WhatsApp"
          className="mt-1"
        />
        <div className="space-y-1">
          <Label htmlFor="notification-whatsapp-opt-in">
            Receber notificacoes no WhatsApp
          </Label>
          <p className="text-sm text-muted-foreground">
            {settingsQuery.data.hasValidPhone
              ? "Ative para receber notificacoes quando houver avisos disponiveis."
              : settingsQuery.data.toggleDisabledReason}
          </p>
        </div>
      </div>

      {showSaveButton ? (
        <Button
          onClick={handleSave}
          disabled={!isDirty || isSaving}
          className="w-full"
        >
          {isSaving ? "Salvando..." : "Salvar configuracao"}
        </Button>
      ) : null}
    </div>
  );
}
