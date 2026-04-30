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
import { normalizePhoneInputToE164 } from "@/lib/phone-format";
import { PHONE_REQUIRED_BLOCKING_MESSAGE } from "@/lib/notifications/settings/notification-preferences";
import { useUser } from "@clerk/nextjs";
import { Badge } from "@/components/ui/badge";

function getWeeklyDigestEnabled(
  settings: SerializedNotificationSettings
): boolean {
  return settings.notificationPreferences.weekly_digest.enabled;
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

type WeeklyAnalysisClientError = Error & {
  code?: string;
  correlationId?: string;
};

function formatWeeklyAnalysisErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Não foi possível disparar a análise semanal.";
  }

  const apiError = error as WeeklyAnalysisClientError;
  return apiError.message || "Não foi possível disparar a análise semanal.";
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
  const [isEditingPhone, setIsEditingPhone] = useState(false);

  const { user: clerkUser } = useUser();
  const clerkEmail = clerkUser?.primaryEmailAddress?.emailAddress ?? null;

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
      setIsEditingPhone(false);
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
  const fallbackPhoneDisplay = settingsQuery.data?.fallbackPhone.display ?? "—";

  const handleOpenPhoneDrawer = (openInEditMode = false) => {
    setManualPhoneInput(settingsQuery.data?.fallbackPhone.display ?? "");
    setPhoneFieldError(null);
    setIsEditingPhone(openInEditMode);
    setShowPhoneDrawer(true);
  };

  const handlePhoneDrawerOpenChange = (open: boolean) => {
    setShowPhoneDrawer(open);

    if (!open) {
      setPhoneFieldError(null);
      setIsEditingPhone(false);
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
          <p className="text-sm leading-6 text-muted-foreground">
            Ative as notificações que fazem mais sentido para você.
          </p>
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
                Receber o resumo semanal das suas finanças.
              </p>
              <Badge variant="secondary">WhatsApp</Badge>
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

        <div className="space-y-3 rounded-2xl border bg-background p-4 opacity-60 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <Label
                htmlFor="monthly-digest-toggle"
                className="text-sm font-medium"
              >
                Resumo mensal
              </Label>
              <p className="text-sm text-muted-foreground">
                Análise das movimentações do mês
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="secondary">WhatsApp</Badge>
                <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  Em breve
                </span>
              </div>
            </div>
            <Checkbox
              id="monthly-digest-toggle"
              checked={false}
              disabled
              aria-label="Ativar resumo mensal"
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
              onClick={() => handleOpenPhoneDrawer(true)}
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
            onClick={() => handleOpenPhoneDrawer()}
            className="w-full"
          >
            Canais de Notificação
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
          title="Canais de Notificação"
          description="Configure por onde você prefere receber suas notificações."
          stickyFooter={
            <Button
              type="button"
              onClick={
                isEditingPhone
                  ? handleSaveManualPhone
                  : () => setIsEditingPhone(true)
              }
              disabled={isPhoneSaving}
              className="w-full"
            >
              {isPhoneSaving
                ? "Salvando..."
                : isEditingPhone
                  ? "Salvar"
                  : "Editar"}
            </Button>
          }
        >
          {showPhoneDrawer ? (
            <div className="overflow-auto max-h-[calc(90vh-80px)] px-6 md:px-[10%] lg:px-[30%] space-y-6">
              <div className="space-y-2">
                <Label
                  id="notification-manual-phone-label"
                  htmlFor={
                    isEditingPhone ? "notification-manual-phone" : undefined
                  }
                >
                  Celular
                </Label>
                {isEditingPhone ? (
                  <Input
                    id="notification-manual-phone"
                    value={manualPhoneInput}
                    onChange={event => setManualPhoneInput(event.target.value)}
                    placeholder="+55 (11) 99999-9999"
                    disabled={isPhoneSaving}
                  />
                ) : (
                  <p
                    aria-labelledby="notification-manual-phone-label"
                    className="min-h-9 py-2 text-sm text-foreground"
                  >
                    {fallbackPhoneDisplay}
                  </p>
                )}
                {settingsQuery.data.detectedPhone.e164 ? (
                  <p className="text-xs text-muted-foreground">
                    Substitui o celular importado do Clerk como prioridade de
                    envio.
                  </p>
                ) : null}
                {phoneFieldError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {phoneFieldError}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label
                  id="notification-email-label"
                  className="text-sm font-medium"
                >
                  Email
                </Label>
                <p
                  aria-labelledby="notification-email-label"
                  className="min-h-9 py-2 text-sm text-foreground"
                >
                  {clerkEmail ?? "—"}
                </p>
              </div>
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  );
}
