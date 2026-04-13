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

function renderWithProviders(props?: {
  showSaveButton?: boolean;
  onSaveStateChange?: (state: {
    onSave: () => void;
    disabled: boolean;
    loading: boolean;
  }) => void;
}) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <WhatsAppNotificationSettings
        showSaveButton={props?.showSaveButton}
        onSaveStateChange={props?.onSaveStateChange}
      />
    </QueryClientProvider>
  );
}

describe("WhatsAppNotificationSettings", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders detected Clerk phone state", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);

    renderWithProviders();

    expect(await screen.findByText("Celular detectado")).toBeInTheDocument();
    expect(screen.getAllByText("+5511999991111")).toHaveLength(2);
    expect(
      screen.getByText("Celular detectado na sua conta")
    ).toBeInTheDocument();
  });

  it("renders saved fallback state", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      fallbackPhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
      },
      effectivePhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
        source: "USER_INPUT",
      },
    });

    renderWithProviders();

    expect(
      await screen.findByDisplayValue("+5511988887777")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Celular de fallback salvo no app")
    ).toBeInTheDocument();
  });

  it("disables the toggle when there is no valid phone", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      toggleDisabledReason:
        "Adicione um celular valido para receber notificacoes no WhatsApp.",
    });

    renderWithProviders();

    const checkbox = await screen.findByRole("checkbox", {
      name: "Receber notificacoes no WhatsApp",
    });

    expect(checkbox).toBeDisabled();
  });

  it("submits blank input as fallback removal", async () => {
    mockedGetNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      fallbackPhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
      },
      effectivePhone: {
        e164: "+5511988887777",
        display: "+5511988887777",
        source: "USER_INPUT",
      },
    });
    mockedUpdateNotificationSettings.mockResolvedValue({
      ...baseSettings,
      detectedPhone: { e164: null, display: null },
      effectivePhone: { e164: null, display: null, source: null },
      hasValidPhone: false,
      toggleDisabledReason:
        "Adicione um celular valido para receber notificacoes no WhatsApp.",
    });

    renderWithProviders();

    const input = (await screen.findByLabelText(
      "Celular de fallback"
    )) as HTMLInputElement;

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar configuracao" })
    );

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalled();
    });

    expect(mockedUpdateNotificationSettings.mock.calls[0]?.[0]).toEqual({
      fallbackPhone: null,
      whatsappOptIn: false,
    });
  });

  it("shows success toast after save", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockResolvedValue({
      ...baseSettings,
      whatsappOptIn: true,
    });

    renderWithProviders();

    const checkbox = await screen.findByRole("checkbox", {
      name: "Receber notificacoes no WhatsApp",
    });

    fireEvent.click(checkbox);
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar configuracao" })
    );

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        variant: "success",
        description: "Configuração salva com sucesso!",
      });
    });
  });

  it("shows backend validation error in Portuguese", async () => {
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockRejectedValue(
      new Error("Digite um celular valido.")
    );

    renderWithProviders();

    const input = (await screen.findByLabelText(
      "Celular de fallback"
    )) as HTMLInputElement;

    fireEvent.change(input, { target: { value: "123" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar configuracao" })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Digite um celular valido."
    );
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Digite um celular valido.",
    });
  });

  it("publishes save state and triggers save through onSaveStateChange", async () => {
    const onSaveStateChange = jest.fn();
    mockedGetNotificationSettings.mockResolvedValue(baseSettings);
    mockedUpdateNotificationSettings.mockResolvedValue({
      ...baseSettings,
      whatsappOptIn: true,
    });

    renderWithProviders({
      showSaveButton: false,
      onSaveStateChange,
    });

    const checkbox = await screen.findByRole("checkbox", {
      name: "Receber notificacoes no WhatsApp",
    });

    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(onSaveStateChange).toHaveBeenCalled();
    });

    const latestState = onSaveStateChange.mock.calls.at(-1)?.[0] as
      | {
          onSave: () => void;
          disabled: boolean;
          loading: boolean;
        }
      | undefined;

    expect(latestState?.disabled).toBe(false);
    latestState?.onSave();

    await waitFor(() => {
      expect(mockedUpdateNotificationSettings).toHaveBeenCalled();
    });

    expect(mockedUpdateNotificationSettings.mock.calls[0]?.[0]).toEqual({
      fallbackPhone: null,
      whatsappOptIn: true,
    });
  });
});
