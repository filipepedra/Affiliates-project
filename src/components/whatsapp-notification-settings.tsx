"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getNotificationSettings,
  triggerWeeklyAnalysisTest,
  updateNotificationSettings,
} from "@/lib/api";
import type { SerializedNotificationSettings } from "@/lib/serializers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { toast } from "@/hooks/use-toast";
import {
  formatBrPhoneInput,
  normalizePhoneInputToE164,
} from "@/lib/phone-format";
import { PHONE_REQUIRED_BLOCKING_MESSAGE } from "@/lib/notifications/settings/notification-preferences";

function getWeeklyDigestEnabled(
  settings: SerializedNotificationSettings
): boolean {
  return settings.notificationPreferences.weekly_digest.enabled;
}

function getEffectivePhoneTitle(
  source: SerializedNotificationSettings["effectivePhone"]["source"]
) {
  if (source === "CLERK") {
    return "Celular ativo (importado do Clerk)";
  }

  if (source === null) {
    return "Celular";
  }

  return "Celular ativo";
}

function getWeeklyAnalysisRuntimeOutcomeLabel(
  runtimeOutcome: "skipped" | "queued" | "sent" | "failed"
) {
  if (runtimeOutcome === "queued") {
    return "envio aceito e enfileirado";
  }

  if (runtimeOutcome === "sent") {
    return "mensagem enviada";
  }

  if (runtimeOutcome === "skipped") {
    return "sem envio por política/sinal no período";
  }

  return "falha no processamento";
}

type WeeklyAnalysisClientErrorCode =
  | "MANUAL_TRIGGER_TEMPLATE_REJECTED"
  | "MANUAL_TRIGGER_PROVIDER_ERROR"
  | "MANUAL_TRIGGER_CONFLICT"
  | "MANUAL_TRIGGER_FAILED";

type WeeklyAnalysisClientError = Error & {
  code?: string;
  correlationId?: string;
};

function formatWeeklyAnalysisErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Não foi possível disparar a análise semanal.";
  }

  const apiError = error as WeeklyAnalysisClientError;
  const errorCode = apiError.code as WeeklyAnalysisClientErrorCode | undefined;
  const correlationSuffix = apiError.correlationId
    ? ` Ref: ${apiError.correlationId}`
    : "";

  if (errorCode === "MANUAL_TRIGGER_TEMPLATE_REJECTED") {
    return apiError.message
      ? apiError.message
      : `Template do WhatsApp rejeitado pelo provedor. Revise o template no Meta e tente novamente.${correlationSuffix}`;
  }

  if (errorCode === "MANUAL_TRIGGER_PROVIDER_ERROR") {
    return apiError.message
      ? apiError.message
      : `Falha do provedor ao enviar a análise semanal.${correlationSuffix}`;
  }

  if (errorCode === "MANUAL_TRIGGER_CONFLICT") {
    return apiError.message
      ? apiError.message
      : `Conflito ao registrar o disparo manual. Tente novamente.${correlationSuffix}`;
  }

  if (errorCode === "MANUAL_TRIGGER_FAILED") {
    return apiError.message
      ? apiError.message
      : `Falha ao disparar a análise semanal.${correlationSuffix}`;
  }

  return apiError.message;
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
  const [weeklyAnalysisFeedback, setWeeklyAnalysisFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [draftWeeklyDigestEnabled, setDraftWeeklyDigestEnabled] =
    useState(false);

  useEffect(() => {
    if (!settingsQuery.data) {
      return;
    }

    setDraftWeeklyDigestEnabled(getWeeklyDigestEnabled(settingsQuery.data));
  }, [settingsQuery.data]);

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

  const weeklyAnalysisTestMutation = useMutation({
    mutationFn: triggerWeeklyAnalysisTest,
    onSuccess: data => {
      const message = `Semana ${data.selection.periodKey}: ${getWeeklyAnalysisRuntimeOutcomeLabel(data.trigger.runtimeOutcome)}.`;
      setWeeklyAnalysisFeedback({
        type: "success",
        message,
      });
      toast({
        variant: "success",
        description: message,
      });
    },
    onError: error => {
      const message = formatWeeklyAnalysisErrorMessage(error);
      setWeeklyAnalysisFeedback({
        type: "error",
        message,
      });
      toast({
        variant: "destructive",
        description: message,
      });
    },
  });

  const isPhoneSaving = savePhoneMutation.isPending;
  const isPreferencesSaving = savePreferencesMutation.isPending;
  const isWeeklyAnalysisRequestPending = weeklyAnalysisTestMutation.isPending;

  const hasManualPhone = Boolean(settingsQuery.data?.fallbackPhone.e164);
  const phoneActionLabel = hasManualPhone
    ? "Alterar celular"
    : "Adicionar celular";

  const handleOpenPhoneDrawer = () => {
    setManualPhoneInput(settingsQuery.data?.fallbackPhone.display ?? "");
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
    const normalizedPhone = normalizePhoneInputToE164(manualPhoneInput);

    if (!normalizedPhone) {
      const message = "Digite um celular válido.";
      setPhoneFieldError(message);
      toast({
        variant: "destructive",
        description: message,
      });
      return;
    }

    setPhoneFieldError(null);
    savePhoneMutation.mutate(normalizedPhone);
  };

  const handleToggleWeeklyDigest = (checked: boolean) => {
    if (!settingsQuery.data) {
      return;
    }

    if (checked && !settingsQuery.data.hasValidPhone) {
      setDraftWeeklyDigestEnabled(getWeeklyDigestEnabled(settingsQuery.data));
      setSaveError(null);
      setBlockedSaveMessage(
        settingsQuery.data.notificationPreferences.weekly_digest
          .blockingMessage ?? PHONE_REQUIRED_BLOCKING_MESSAGE
      );
      return;
    }

    setDraftWeeklyDigestEnabled(checked);
    setSaveError(null);
    setBlockedSaveMessage(null);
  };

  const handleSaveNotificationChanges = () => {
    if (!settingsQuery.data) {
      return;
    }

    if (draftWeeklyDigestEnabled && !settingsQuery.data.hasValidPhone) {
      setBlockedSaveMessage(
        settingsQuery.data.notificationPreferences.weekly_digest
          .blockingMessage ?? PHONE_REQUIRED_BLOCKING_MESSAGE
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

  return (
    <>
      <div className="space-y-6 pb-2">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-foreground">WhatsApp</p>
          <p className="text-sm leading-6 text-muted-foreground">
            Ative as notificações que fazem mais sentido para você.
          </p>
        </div>

        <div className="space-y-3 rounded-2xl border bg-background p-4 shadow-sm">
          <div className="space-y-1">
            <p className="text-sm font-medium">
              {getEffectivePhoneTitle(settingsQuery.data.effectivePhone.source)}
            </p>
            <p className="text-sm text-muted-foreground">
              {settingsQuery.data.effectivePhone.display ??
                "Nenhum celular válido"}
            </p>
          </div>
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
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setWeeklyAnalysisFeedback(null);
              weeklyAnalysisTestMutation.mutate();
            }}
            disabled={isWeeklyAnalysisRequestPending}
            className="w-full"
          >
            {isWeeklyAnalysisRequestPending
              ? "Disparando..."
              : "Receber Análise Semanal"}
          </Button>
        </div>

        {weeklyAnalysisFeedback ? (
          <p
            className={
              weeklyAnalysisFeedback.type === "error"
                ? "text-sm text-destructive"
                : "text-sm text-foreground"
            }
            role={weeklyAnalysisFeedback.type === "error" ? "alert" : "status"}
          >
            {weeklyAnalysisFeedback.message}
          </p>
        ) : null}
      </div>

      <Drawer open={showPhoneDrawer} onOpenChange={handlePhoneDrawerOpenChange}>
        <DrawerContent
          className="max-h-[90vh] px-0"
          title="Configurar telefone"
          description="Atualize o celular para receber notificações no WhatsApp."
          stickyFooter={
            <div className="flex flex-col gap-3">
              <Button
                type="button"
                onClick={handleSaveManualPhone}
                disabled={isPhoneSaving}
                className="w-full"
              >
                {isPhoneSaving ? "Salvando..." : "Salvar celular"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePhoneDrawerOpenChange(false)}
                disabled={isPhoneSaving}
                className="w-full"
              >
                Voltar
              </Button>
            </div>
          }
        >
          {showPhoneDrawer ? (
            <div className="overflow-auto max-h-[calc(90vh-80px)] px-6 md:px-[10%] lg:px-[30%]">
              <div className="space-y-2">
                <Label htmlFor="notification-manual-phone">Celular</Label>
                <Input
                  id="notification-manual-phone"
                  value={manualPhoneInput}
                  onChange={event =>
                    setManualPhoneInput(formatBrPhoneInput(event.target.value))
                  }
                  placeholder="+55 (11) 99999-9999"
                  disabled={isPhoneSaving}
                />
                {phoneFieldError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {phoneFieldError}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  );
}
