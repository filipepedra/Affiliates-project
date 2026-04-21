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
import { getNotificationSettings, updateNotificationSettings } from "@/lib/api";
import { toast } from "@/hooks/use-toast";

jest.mock("@/lib/api", () => ({
  getNotificationSettings: jest.fn(),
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

  it("renders main screen with toggle and two actions", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(await screen.findByText("Resumo semanal")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Configurar telefone" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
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
