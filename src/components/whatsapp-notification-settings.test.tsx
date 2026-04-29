import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WhatsAppNotificationSettings } from "./whatsapp-notification-settings";
import {
  getNotificationSettings,
  triggerWeeklyAnalysisTest,
  updateNotificationSettings,
} from "@/lib/api";
import { toast } from "@/hooks/use-toast";

jest.mock("@/lib/api", () => ({
  getNotificationSettings: jest.fn(),
  triggerWeeklyAnalysisTest: jest.fn(),
  updateNotificationSettings: jest.fn(),
}));

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

const mockedGetNotificationSettings =
  getNotificationSettings as jest.MockedFunction<
    typeof getNotificationSettings
  >;
const mockedUpdateNotificationSettings =
  updateNotificationSettings as jest.MockedFunction<
    typeof updateNotificationSettings
  >;
const mockedTriggerWeeklyAnalysisTest =
  triggerWeeklyAnalysisTest as jest.MockedFunction<
    typeof triggerWeeklyAnalysisTest
  >;

const baseSettings = {
  detectedPhone: {
    e164: "+5511999991111",
    display: "+55 (11) 99999-1111",
  },
  fallbackPhone: {
    e164: null,
    display: null,
  },
  effectivePhone: {
    e164: "+5511999991111",
    display: "+55 (11) 99999-1111",
    source: "CLERK" as const,
  },
  hasValidPhone: true,
  channelReadiness: {
    whatsapp: {
      channel: "WHATSAPP" as const,
      ready: true,
      statusLabel: "pronto para ativar",
      blockingReasons: [],
    },
  },
  notificationPreferences: {
    weekly_digest: {
      kind: "weekly_digest" as const,
      channel: "WHATSAPP" as const,
      enabled: false,
      blocked: false,
      blockingReasons: [],
      blockingMessage: null,
    },
  },
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWithProviders() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <WhatsAppNotificationSettings />
    </QueryClientProvider>
  );
}

describe("WhatsAppNotificationSettings", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("renders main screen with toggle and three actions", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(await screen.findByText("Resumo semanal")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Configurar telefone" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Receber Análise Semanal" })
    ).toBeInTheDocument();
  });

  it("renders notification option cards with channel badges and disabled monthly option", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(await screen.findByText("Resumo semanal")).toBeInTheDocument();
    expect(
      screen.getByText("Acompanhamento das movimentações a cada semana")
    ).toBeInTheDocument();
    expect(screen.getByText("Resumo mensal")).toBeInTheDocument();
    expect(
      screen.getByText("Análise das movimentações do mês")
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("channel-badge")).toHaveLength(2);

    const monthlyToggle = screen.getByLabelText("Ativar resumo mensal");
    expect(monthlyToggle).toBeDisabled();
    expect(monthlyToggle).not.toBeChecked();

    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Configurar telefone" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Receber Análise Semanal" })
    ).toBeInTheDocument();
  });

  it("runs weekly analysis trigger, disables duplicate clicks while pending, and shows success state", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    let resolveTrigger: (
      value: Awaited<ReturnType<typeof triggerWeeklyAnalysisTest>>
    ) => void = () => undefined;
    const triggerPromise = new Promise<
      Awaited<ReturnType<typeof triggerWeeklyAnalysisTest>>
    >(resolve => {
      resolveTrigger = resolve;
    });

    mockedTriggerWeeklyAnalysisTest.mockReturnValueOnce(triggerPromise);

    renderWithProviders();

    const button = await screen.findByRole("button", {
      name: "Receber Análise Semanal",
    });

    fireEvent.click(button);

    await waitFor(() => {
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent("Disparando...");
    });

    fireEvent.click(button);
    expect(mockedTriggerWeeklyAnalysisTest).toHaveBeenCalledTimes(1);

    resolveTrigger({
      correlationId: "corr-1",
      selection: {
        periodKey: "2026-04-14",
        hasMovement: true,
        startAt: "2026-04-14T03:00:00.000Z",
        endAt: "2026-04-21T02:59:59.999Z",
      },
      trigger: {
        success: true,
        runtimeOutcome: "queued",
        reasonCodes: [],
      },
    });

    await waitFor(() => {
      expect(button).not.toBeDisabled();
    });

    const expectedMessage = "Semana 2026-04-14: envio aceito e enfileirado.";
    expect(await screen.findByRole("status")).toHaveTextContent(
      expectedMessage
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "success",
      description: expectedMessage,
    });
  });

  it("shows actionable template rejection error with provider code and correlation reference", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedTriggerWeeklyAnalysisTest.mockRejectedValueOnce(
      Object.assign(
        new Error(
          "Template WhatsApp rejeitado pelo provedor (código 132018). Revise a configuração no Meta e tente novamente. Ref: corr-err-1"
        ),
        {
          code: "MANUAL_TRIGGER_TEMPLATE_REJECTED",
          correlationId: "corr-err-1",
        }
      )
    );

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Receber Análise Semanal" })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Template WhatsApp rejeitado pelo provedor (código 132018). Revise a configuração no Meta e tente novamente. Ref: corr-err-1"
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description:
        "Template WhatsApp rejeitado pelo provedor (código 132018). Revise a configuração no Meta e tente novamente. Ref: corr-err-1",
    });
  });

  it("surfaces configuration-missing backend feedback for weekly analysis trigger", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedTriggerWeeklyAnalysisTest.mockRejectedValueOnce(
      Object.assign(
        new Error(
          "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente. Ref: corr-config-1"
        ),
        {
          code: "MANUAL_TRIGGER_CONFIGURATION_MISSING",
          correlationId: "corr-config-1",
        }
      )
    );

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Receber Análise Semanal" })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente. Ref: corr-config-1"
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description:
        "Configuração do WhatsApp incompleta. Revise as variáveis obrigatórias e tente novamente. Ref: corr-config-1",
    });
  });

  it("shows a generic fallback when weekly analysis fails without an Error object", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedTriggerWeeklyAnalysisTest.mockRejectedValueOnce("boom");

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Receber Análise Semanal" })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Não foi possível disparar a análise semanal."
    );
  });

  it("blocks weekly_digest activation on toggle click when user has no valid phone", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: false,
          statusLabel: "falta celular válido",
          blockingReasons: ["missing_valid_phone"],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          ...baseSettings.notificationPreferences.weekly_digest,
          blockingMessage: "Você precisa de um celular válido para ativar.",
        },
      },
    });

    renderWithProviders();

    const toggle = await screen.findByLabelText("Ativar resumo semanal");
    fireEvent.click(toggle);
    expect(mockedUpdateNotificationSettings).not.toHaveBeenCalled();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Você precisa de um celular válido para ativar."
    );
    expect(
      within(alert).getByRole("button", { name: "Adicionar celular" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Ativar resumo semanal")).not.toBeChecked();
  });

  it("allows enabling weekly digest after saving a valid phone", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: false,
          statusLabel: "falta celular válido",
          blockingReasons: ["missing_valid_phone"],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          ...baseSettings.notificationPreferences.weekly_digest,
          blockingMessage: "Você precisa de um celular válido para ativar.",
        },
      },
    });

    mockedUpdateNotificationSettings
      .mockResolvedValueOnce({
        ...baseSettings,
        fallbackPhone: {
          e164: "+5511988887777",
          display: "+55 (11) 98888-7777",
        },
        effectivePhone: {
          e164: "+5511988887777",
          display: "+55 (11) 98888-7777",
          source: "USER_INPUT",
        },
      })
      .mockResolvedValueOnce({
        ...baseSettings,
        fallbackPhone: {
          e164: "+5511988887777",
          display: "+55 (11) 98888-7777",
        },
        effectivePhone: {
          e164: "+5511988887777",
          display: "+55 (11) 98888-7777",
          source: "USER_INPUT",
        },
        notificationPreferences: {
          weekly_digest: {
            ...baseSettings.notificationPreferences.weekly_digest,
            enabled: true,
          },
        },
      });

    renderWithProviders();

    const toggle = await screen.findByLabelText("Ativar resumo semanal");
    fireEvent.click(toggle);

    const alert = await screen.findByRole("alert");
    fireEvent.click(
      within(alert).getByRole("button", { name: "Adicionar celular" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "+5511988887777" } });
    expect(input.value).toBe("+55 (11) 98888-7777");
    fireEvent.click(screen.getByRole("button", { name: "Salvar celular" }));

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledWith({
        fallbackPhone: "+5511988887777",
      });
    });

    expect(await screen.findByText("Resumo semanal")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Ativar resumo semanal"));
    expect(screen.getByLabelText("Ativar resumo semanal")).toBeChecked();

    fireEvent.click(
      screen.getByRole("button", { name: "Salvar", hidden: true })
    );

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledWith({
        notificationPreferences: {
          weekly_digest: true,
        },
      });
    });

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        variant: "success",
        description: "Notificações salvas com sucesso!",
      });
    });
  });

  it("rejects invalid manual phone format before calling the API", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar telefone" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12345" } });
    expect(input.value).toBe("+55 (12) 345");
    fireEvent.click(screen.getByRole("button", { name: "Salvar celular" }));

    expect(mockedUpdateNotificationSettings).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Digite um celular válido."
    );
  });

  it("shows a destructive toast when manual phone save fails", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockRejectedValueOnce(
      new Error("Falha ao salvar celular.")
    );

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar telefone" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "+5511988887777" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar celular" }));

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledWith({
        fallbackPhone: "+5511988887777",
      });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Falha ao salvar celular."
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Falha ao salvar celular.",
    });
  });

  it("renders phone drawer actions stacked and without E.164 helper text", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Configurar telefone" })
    );

    expect(
      screen.queryByText(
        "Salve um celular manual em formato E.164 para usar no WhatsApp."
      )
    ).not.toBeInTheDocument();

    const drawerButtons = screen.getAllByRole("button", {
      name: /Salvar celular|Voltar/,
    });
    expect(drawerButtons[0]).toHaveTextContent("Salvar celular");
    expect(drawerButtons[1]).toHaveTextContent("Voltar");
  });

  it("shows clerk phone as active default when valid", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(
      await screen.findByText("Celular ativo (importado do Clerk)")
    ).toBeInTheDocument();
    expect(screen.getByText("+55 (11) 99999-1111")).toBeInTheDocument();
    expect(screen.queryByText("celular manual ativo")).not.toBeInTheDocument();
    expect(screen.queryByText("pronto para ativar")).not.toBeInTheDocument();
  });

  it("shows a neutral phone title when no effective phone exists", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      notificationPreferences: baseSettings.notificationPreferences,
    });

    renderWithProviders();

    expect(await screen.findByText("Celular")).toBeInTheDocument();
    expect(screen.getByText("Nenhum celular válido")).toBeInTheDocument();
  });

  it("shows backend validation error in Portuguese", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockRejectedValueOnce(
      new Error("Dados inválidos para notificações.")
    );

    renderWithProviders();

    fireEvent.click(await screen.findByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dados inválidos para notificações."
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Dados inválidos para notificações.",
    });
  });
});
