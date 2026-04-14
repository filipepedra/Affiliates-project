import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  whatsappOptIn: false,
  hasValidPhone: true,
  toggleDisabledReason: null,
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
    jest.clearAllMocks();
  });

  it("renders overview with add phone button when no manual phone exists", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(await screen.findByText("Celular ativo")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Adicionar telefone" })
    ).toBeInTheDocument();
  });

  it("renders edit phone button when manual phone is already saved", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      fallbackPhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
      },
      effectivePhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
        source: "USER_INPUT" as const,
      },
    });

    renderWithProviders();

    expect(await screen.findByText("Celular manual")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Editar telefone" })
    ).toBeInTheDocument();
  });

  it("moves from overview to phone form when clicking add phone", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Adicionar telefone" })
    );

    expect(await screen.findByLabelText("Celular")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Salvar telefone" })
    ).toBeInTheDocument();
  });

  it("submits trimmed manual phone without checkbox payload", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockResolvedValue({
      ...baseSettings,
      fallbackPhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
      },
      effectivePhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
        source: "USER_INPUT" as const,
      },
      whatsappOptIn: true,
    });

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Adicionar telefone" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  (11) 98888-7777  " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar telefone" }));

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalledWith(
        {
          fallbackPhone: "(11) 98888-7777",
          whatsappOptIn: true,
        },
        expect.any(Object)
      );
    });
  });

  it("returns to overview and shows success toast after saving", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockResolvedValue({
      ...baseSettings,
      fallbackPhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
      },
      effectivePhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
        source: "USER_INPUT" as const,
      },
      whatsappOptIn: true,
    });

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Adicionar telefone" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "+5511988887777" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar telefone" }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        variant: "success",
        description: "Telefone salvo com sucesso!",
      });
    });

    expect(await screen.findByText("Celular ativo")).toBeInTheDocument();
  });

  it("shows backend validation error in Portuguese", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockRejectedValue(
      new Error("Digite um celular valido.")
    );

    renderWithProviders();

    fireEvent.click(
      await screen.findByRole("button", { name: "Adicionar telefone" })
    );

    const input = (await screen.findByLabelText("Celular")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar telefone" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Digite um celular valido."
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Digite um celular valido.",
    });
  });
});
