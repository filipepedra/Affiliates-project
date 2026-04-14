"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getNotificationSettings, updateNotificationSettings } from "@/lib/api";
import type { SerializedNotificationSettings } from "@/lib/serializers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";

type NotificationSettingsStep = "overview" | "phone_form";

function getEffectiveSourceLabel(
  source: SerializedNotificationSettings["effectivePhone"]["source"]
) {
  if (source === "USER_INPUT") {
    return "Celular manual configurado como principal";
  }

  if (source === "CLERK") {
    return "Celular detectado na sua conta";
  }

  return "Nenhum celular ativo";
}

export function WhatsAppNotificationSettings() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["notification-settings"],
    queryFn: getNotificationSettings,
  });
  const [step, setStep] = useState<NotificationSettingsStep>("overview");
  const [manualPhoneInput, setManualPhoneInput] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) {
      return;
    }

    setManualPhoneInput(settingsQuery.data.fallbackPhone.e164 ?? "");
    setFieldError(null);
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: updateNotificationSettings,
    onSuccess: updatedSettings => {
      queryClient.setQueryData(["notification-settings"], updatedSettings);
      setStep("overview");
      setFieldError(null);
      toast({
        variant: "success",
        description: "Telefone salvo com sucesso!",
      });
    },
    onError: error => {
      const message =
        error instanceof Error ? error.message : "Erro ao salvar telefone";

      setFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
    },
  });

  const isSaving = saveMutation.isPending;
  const mutateNotificationSettings = saveMutation.mutate;

  const hasManualPhone = Boolean(settingsQuery.data?.fallbackPhone.e164);
  const addOrEditPhoneLabel = hasManualPhone
    ? "Editar telefone"
    : "Adicionar telefone";

  const trimmedManualPhone = useMemo(
    () => manualPhoneInput.trim(),
    [manualPhoneInput]
  );

  const handleOpenPhoneForm = () => {
    setManualPhoneInput(settingsQuery.data?.fallbackPhone.e164 ?? "");
    setFieldError(null);
    setStep("phone_form");
  };

  const handleBackToOverview = () => {
    setFieldError(null);
    setStep("overview");
  };

  const handleSaveManualPhone = () => {
    if (!trimmedManualPhone) {
      const message = "Digite um celular valido.";
      setFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
      return;
    }

    setFieldError(null);
    mutateNotificationSettings({
      fallbackPhone: trimmedManualPhone,
      whatsappOptIn: true,
    });
  };

  if (settingsQuery.isLoading && !settingsQuery.data) {
    return (
      <div className="pt-2 text-sm text-muted-foreground">Carregando...</div>
    );
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <div className="pt-2 text-sm text-muted-foreground">
        Nao foi possivel carregar as configuracoes.
      </div>
    );
  }

  return (
    <div className="space-y-6 py-4">
      {step === "overview" ? (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium">WhatsApp</p>
            <p className="text-sm text-muted-foreground">
              {getEffectiveSourceLabel(
                settingsQuery.data.effectivePhone.source
              )}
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

            {settingsQuery.data.fallbackPhone.display ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">Celular manual</p>
                <p className="text-sm text-muted-foreground">
                  {settingsQuery.data.fallbackPhone.display}
                </p>
              </div>
            ) : null}
          </div>

          <Button onClick={handleOpenPhoneForm} className="w-full">
            {addOrEditPhoneLabel}
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="notification-manual-phone">Celular</Label>
            <Input
              id="notification-manual-phone"
              value={manualPhoneInput}
              onChange={event => setManualPhoneInput(event.target.value)}
              placeholder="+55 11 99999-9999"
              disabled={isSaving}
            />
            <p className="text-sm text-muted-foreground">
              Ao salvar, este numero se torna principal e as notificacoes de
              WhatsApp serao ativadas automaticamente.
            </p>
            {fieldError ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldError}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleBackToOverview}
              disabled={isSaving}
            >
              Voltar
            </Button>
            <Button
              type="button"
              onClick={handleSaveManualPhone}
              disabled={isSaving}
            >
              {isSaving ? "Salvando..." : "Salvar telefone"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
