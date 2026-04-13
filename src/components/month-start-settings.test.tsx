import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MonthStartSettings } from "./month-start-settings";
import { api } from "@/lib/api";
import { toast } from "@/hooks/use-toast";

const mockUseCurrentUser = jest.fn();

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => mockUseCurrentUser(),
}));

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  api: {
    patch: jest.fn(),
  },
}));

jest.mock("@/components/month-start-day-picker", () => ({
  MonthStartDayPicker: ({
    trigger,
    onChange,
  }: {
    trigger: ReactNode;
    onChange: (value: number) => void;
  }) => (
    <div>
      {trigger}
      <button onClick={() => onChange(2)}>Selecionar dia 02</button>
    </div>
  ),
}));

function renderComponent(props?: {
  onClose?: () => void;
  showSaveButton?: boolean;
  onSaveStateChange?: (state: {
    onSave: () => void;
    disabled: boolean;
    loading: boolean;
  }) => void;
}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MonthStartSettings
        onClose={props?.onClose}
        showSaveButton={props?.showSaveButton}
        onSaveStateChange={props?.onSaveStateChange}
      />
    </QueryClientProvider>
  );
}

describe("MonthStartSettings", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseCurrentUser.mockReturnValue({
      user: {
        monthStartDay: 1,
      },
    });
  });

  it("shows success toast and closes on successful save", async () => {
    const onClose = jest.fn();
    (api.patch as jest.Mock).mockResolvedValue({
      data: {
        monthStartDay: 2,
      },
    });

    renderComponent({ onClose });

    fireEvent.click(screen.getByRole("button", { name: "Selecionar dia 02" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar configuração" })
    );

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        variant: "success",
        description: "Configuração salva com sucesso!",
      });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows destructive toast when save fails", async () => {
    (api.patch as jest.Mock).mockRejectedValue(new Error("Falha ao salvar"));

    renderComponent();

    fireEvent.click(screen.getByRole("button", { name: "Selecionar dia 02" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar configuração" })
    );

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith({
        variant: "destructive",
        description: "Falha ao salvar",
      });
    });
  });

  it("publishes save state and triggers save through onSaveStateChange", async () => {
    const onSaveStateChange = jest.fn();
    (api.patch as jest.Mock).mockResolvedValue({
      data: {
        monthStartDay: 2,
      },
    });

    renderComponent({
      showSaveButton: false,
      onSaveStateChange,
    });

    fireEvent.click(screen.getByRole("button", { name: "Selecionar dia 02" }));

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
      expect(api.patch).toHaveBeenCalledWith("/users", { monthStartDay: 2 });
    });
  });
});
