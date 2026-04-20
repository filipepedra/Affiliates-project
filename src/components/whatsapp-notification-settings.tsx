"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getNotificationSettings, updateNotificationSettings } from "@/lib/api";
import type { SerializedNotificationSettings } from "@/lib/serializers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { toast } from "@/hooks/use-toast";
import { E164_PHONE_REGEX } from "@/lib/validations/notifications";

function getEffectiveSourceLabel(
  source: SerializedNotificationSettings["effectivePhone"]["source"]
) {
  if (source === "USER_INPUT") {
    return "celular manual ativo";
  }

  if (source === "CLERK") {
    return "celular detectado ativo";
  }

  return "sem celular ativo";
}

function getWeeklyDigestEnabled(
  settings: SerializedNotificationSettings
): boolean {
  return settings.notificationPreferences.weekly_digest.enabled;
}

export function WhatsAppNotificationSettings() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["notification-settings"],
    queryFn: getNotificationSettings,
  });

  const [showPhoneDrawer, setShowPhoneDrawer] = useState(false);
  const [manualPhoneInput, setManualPhoneInput] = useState("");
  const [phoneFieldError, setPhoneFieldError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [blockedSaveMessage, setBlockedSaveMessage] = useState<string | null>(
    null
  );
  const [draftWeeklyDigestEnabled, setDraftWeeklyDigestEnabled] =
    useState(false);
  const [hasInitializedDraft, setHasInitializedDraft] = useState(false);
  const [isDraftDirty, setIsDraftDirty] = useState(false);

  useEffect(() => {
    if (!settingsQuery.data) {
      return;
    }

    setManualPhoneInput(settingsQuery.data.fallbackPhone.e164 ?? "");
    setPhoneFieldError(null);

    if (!hasInitializedDraft || !isDraftDirty) {
      setDraftWeeklyDigestEnabled(getWeeklyDigestEnabled(settingsQuery.data));
    }

    if (!hasInitializedDraft) {
      setHasInitializedDraft(true);
    }
  }, [settingsQuery.data, hasInitializedDraft, isDraftDirty]);

  const savePhoneMutation = useMutation({
    mutationFn: async (fallbackPhone: string) =>
      updateNotificationSettings({
        fallbackPhone,
      }),
    onSuccess: updatedSettings => {
      queryClient.setQueryData(["notification-settings"], updatedSettings);
      setShowPhoneDrawer(false);
      setPhoneFieldError(null);
      setSaveError(null);
      toast({
        variant: "success",
        description: "Celular salvo com sucesso!",
      });
    },
    onError: error => {
      const message =
        error instanceof Error ? error.message : "Erro ao salvar celular.";

      setPhoneFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
    },
  });

  const savePreferencesMutation = useMutation({
    mutationFn: async (weeklyDigestEnabled: boolean) =>
      updateNotificationSettings({
        notificationPreferences: {
          weekly_digest: weeklyDigestEnabled,
        },
      }),
    onSuccess: updatedSettings => {
      queryClient.setQueryData(["notification-settings"], updatedSettings);
      setDraftWeeklyDigestEnabled(getWeeklyDigestEnabled(updatedSettings));
      setIsDraftDirty(false);
      setSaveError(null);
      setBlockedSaveMessage(null);
      toast({
        variant: "success",
        description: "Notificações salvas com sucesso!",
      });
    },
    onError: error => {
      const message =
        error instanceof Error ? error.message : "Erro ao salvar notificações.";

      setSaveError(message);

      toast({
        variant: "destructive",
        description: message,
      });
    },
  });

  const isPhoneSaving = savePhoneMutation.isPending;
  const isPreferencesSaving = savePreferencesMutation.isPending;

  const trimmedManualPhone = useMemo(
    () => manualPhoneInput.trim(),
    [manualPhoneInput]
  );

  const hasManualPhone = Boolean(settingsQuery.data?.fallbackPhone.e164);
  const phoneActionLabel = hasManualPhone
    ? "Alterar celular"
    : "Adicionar celular";

  const handleOpenPhoneDrawer = () => {
    setManualPhoneInput(settingsQuery.data?.fallbackPhone.e164 ?? "");
    setPhoneFieldError(null);
    setShowPhoneDrawer(true);
  };

  const handlePhoneDrawerOpenChange = (open: boolean) => {
    setShowPhoneDrawer(open);

    if (!open) {
      setPhoneFieldError(null);
    }
  };

  const handleSaveManualPhone = () => {
    if (!trimmedManualPhone) {
      const message = "Digite um celular válido.";
      setPhoneFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
      return;
    }

    if (!E164_PHONE_REGEX.test(trimmedManualPhone)) {
      const message = "Digite um celular válido.";
      setPhoneFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
      return;
    }

    setPhoneFieldError(null);
    savePhoneMutation.mutate(trimmedManualPhone);
  };

  const handleToggleWeeklyDigest = (checked: boolean) => {
    setDraftWeeklyDigestEnabled(checked);
    setIsDraftDirty(true);
    setSaveError(null);
    setBlockedSaveMessage(null);
  };

  const handleSaveNotificationChanges = () => {
    if (!settingsQuery.data) {
      return;
    }

    if (draftWeeklyDigestEnabled && !settingsQuery.data.hasValidPhone) {
      setBlockedSaveMessage(
        settingsQuery.data.notificationPreferences.weekly_digest.blockingMessage
      );
      return;
    }

    setBlockedSaveMessage(null);
    savePreferencesMutation.mutate(draftWeeklyDigestEnabled);
  };

  if (settingsQuery.isLoading && !settingsQuery.data) {
    return (
      <div className="pt-2 text-sm text-muted-foreground">Carregando...</div>
    );
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <div className="pt-2 text-sm text-muted-foreground">
        Não foi possível carregar as configurações.
      </div>
    );
  }

  const whatsappReadiness = settingsQuery.data.channelReadiness.whatsapp;

  return (
    <>
      <div className="space-y-6 pb-2">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">WhatsApp</p>
          <p className="text-sm leading-6 text-muted-foreground">
            Ative as notificações que fazem mais sentido para você.
          </p>
          <p className="text-sm text-muted-foreground">
            {getEffectiveSourceLabel(settingsQuery.data.effectivePhone.source)}
          </p>
          <p className="text-sm text-muted-foreground">
            {whatsappReadiness.statusLabel}
          </p>
        </div>

        <div className="space-y-3 rounded-2xl border bg-background p-4 shadow-sm">
          <div className="space-y-1">
            <p className="text-sm font-medium">Celular ativo</p>
            <p className="text-sm text-muted-foreground">
              {settingsQuery.data.effectivePhone.display ??
                "Nenhum celular válido"}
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

        <div className="space-y-3 rounded-2xl border bg-background p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <Label
                htmlFor="weekly-digest-toggle"
                className="text-sm font-medium"
              >
                Resumo semanal
              </Label>
              <p className="text-sm text-muted-foreground">
                Receber o resumo semanal no WhatsApp.
              </p>
            </div>
            <Checkbox
              id="weekly-digest-toggle"
              checked={draftWeeklyDigestEnabled}
              onCheckedChange={checked =>
                handleToggleWeeklyDigest(checked === true)
              }
              disabled={isPreferencesSaving}
              aria-label="Ativar resumo semanal"
            />
          </div>
        </div>

        {saveError ? (
          <p className="text-sm text-destructive" role="alert">
            {saveError}
          </p>
        ) : null}

        {blockedSaveMessage ? (
          <div
            className="space-y-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4"
            role="alert"
          >
            <p className="text-sm text-destructive">{blockedSaveMessage}</p>
            <Button
              type="button"
              variant="outline"
              onClick={handleOpenPhoneDrawer}
              className="w-full"
            >
              {phoneActionLabel}
            </Button>
          </div>
        ) : null}

        <div className="flex flex-col gap-3">
          <Button
            type="button"
            onClick={handleSaveNotificationChanges}
            disabled={isPreferencesSaving}
            className="w-full"
          >
            {isPreferencesSaving ? "Salvando..." : "Salvar"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleOpenPhoneDrawer}
            className="w-full"
          >
            Configurar telefone
          </Button>
        </div>
      </div>

      <Drawer open={showPhoneDrawer} onOpenChange={handlePhoneDrawerOpenChange}>
        <DrawerContent
          className="max-h-[90vh] px-0"
          title="Configurar telefone"
          description="Adicione um telefone manual para receber notificações no WhatsApp."
        >
          {showPhoneDrawer ? (
            <div className="overflow-auto max-h-[calc(90vh-80px)] px-6 md:px-[10%] lg:px-[30%]">
              <div className="space-y-2">
                <Label htmlFor="notification-manual-phone">Celular</Label>
                <Input
                  id="notification-manual-phone"
                  value={manualPhoneInput}
                  onChange={event => setManualPhoneInput(event.target.value)}
                  placeholder="+5511999999999"
                  disabled={isPhoneSaving}
                />
                <p className="text-sm text-muted-foreground">
                  Salve um celular manual em formato E.164 para usar no
                  WhatsApp.
                </p>
                {phoneFieldError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {phoneFieldError}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handlePhoneDrawerOpenChange(false)}
                  disabled={isPhoneSaving}
                >
                  Voltar
                </Button>
                <Button
                  type="button"
                  onClick={handleSaveManualPhone}
                  disabled={isPhoneSaving}
                >
                  {isPhoneSaving ? "Salvando..." : "Salvar celular"}
                </Button>
              </div>
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  );
}
