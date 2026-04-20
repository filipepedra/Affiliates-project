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
    display: "+5511999991111",
  },
  fallbackPhone: {
    e164: null,
    display: null,
  },
  effectivePhone: {
    e164: "+5511999991111",
    display: "+5511999991111",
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
      screen.getByRole("button", { name: "Adicionar celular" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Salvar notificacoes" })
    ).toBeInTheDocument();
  });

  it("blocks save when weekly_digest is enabled without valid phone and shows CTA", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: false,
          statusLabel: "falta celular valido",
          blockingReasons: ["missing_valid_phone"],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          ...baseSettings.notificationPreferences.weekly_digest,
          blockingMessage: "Voce precisa de um celular valido para ativar.",
        },
      },
    });

    renderWithProviders();

    const toggle = await screen.findByLabelText("Ativar resumo semanal");
    fireEvent.click(toggle);
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar notificacoes" })
    );

    expect(mockedUpdateNotificationSettings).not.toHaveBeenCalled();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Voce precisa de um celular valido para ativar."
    );
    expect(
      within(alert).getByRole("button", { name: "Adicionar celular" })
    ).toBeInTheDocument();
  });

  it("keeps local toggle intent after phone save and allows final save", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      channelReadiness: {
        whatsapp: {
          channel: "WHATSAPP",
          ready: false,
          statusLabel: "falta celular valido",
          blockingReasons: ["missing_valid_phone"],
        },
      },
      notificationPreferences: {
        weekly_digest: {
          ...baseSettings.notificationPreferences.weekly_digest,
          blockingMessage: "Voce precisa de um celular valido para ativar.",
        },
      },
    });

    mockedUpdateNotificationSettings
      .mockResolvedValueOnce({
        ...baseSettings,
        fallbackPhone: {
          e164: "+5511988887777",
          display: "+5511988887777",
        },
        effectivePhone: {
          e164: "+5511988887777",
          display: "+5511988887777",
          source: "USER_INPUT",
        },
      })
      .mockResolvedValueOnce({
        ...baseSettings,
        fallbackPhone: {
          e164: "+5511988887777",
          display: "+5511988887777",
        },
        effectivePhone: {
          e164: "+5511988887777",
          display: "+5511988887777",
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
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar notificacoes" })
    );

    const alert = await screen.findByRole("alert");
    fireEvent.click(
      within(alert).getByRole("button", { name: "Adicionar celular" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: " +55 11 98888-7777 " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar celular" }));

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledWith({
        fallbackPhone: "+55 11 98888-7777",
      });
    });

    expect(await screen.findByText("Resumo semanal")).toBeInTheDocument();
    expect(screen.getByLabelText("Ativar resumo semanal")).toBeChecked();

    fireEvent.click(
      screen.getByRole("button", { name: "Salvar notificacoes" })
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
        description: "Notificacoes salvas com sucesso!",
      });
    });
  });

  it("shows clerk phone as active default when valid", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(
      await screen.findByText("celular detectado ativo")
    ).toBeInTheDocument();
    expect(screen.getAllByText("+5511999991111").length).toBeGreaterThan(0);
  });

  it("shows backend validation error in Portuguese", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockRejectedValueOnce(
      new Error("Dados invalidos para notificacoes.")
    );

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Salvar notificacoes" })
    );

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dados invalidos para notificacoes."
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Dados invalidos para notificacoes.",
    });
  });
});
