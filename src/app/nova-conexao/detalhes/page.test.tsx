import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import DadosPage from "./page";
import { toast } from "@/hooks/use-toast";
import { ConsentStatus } from "@prisma/client";

const mockConnectBank = jest.fn();
const mockSyncConsentsAsync = jest.fn();
const defaultSelectedBank = {
  value: "banco-1",
  label: "Banco 1",
  logo: "",
};
let mockSelectedBank: typeof defaultSelectedBank | null = null;

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => <img alt="" {...props} />,
}));

jest.mock("@/hooks/use-safe-back", () => ({
  useSafeBack: () => jest.fn(),
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}));

jest.mock("@/components/ui/accordion", () => ({
  Accordion: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AccordionItem: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  AccordionTrigger: ({ children }: { children: ReactNode }) => (
    <button>{children}</button>
  ),
  AccordionContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => (
    <button>{children}</button>
  ),
  SelectValue: () => <span>Indeterminado</span>,
  SelectContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogTrigger: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => ({
    user: {
      cpfNumbers: "12345678900",
      cpf: "123.456.789-00",
      name: "Thomas",
    },
  }),
}));

jest.mock("@/contexts/BankSelectionContext", () => ({
  useBankSelection: () => ({
    selectedBank: mockSelectedBank,
  }),
}));

jest.mock("@/hooks/use-bank-connection", () => ({
  useBankConnection: () => ({
    connectBank: mockConnectBank,
    isConnecting: false,
  }),
}));

jest.mock("@/hooks/use-consents", () => ({
  useConsents: () => ({
    syncConsentsAsync: mockSyncConsentsAsync,
  }),
}));

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

describe("nova-conexao/detalhes page", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSelectedBank = null;
    mockSyncConsentsAsync.mockResolvedValue({ consents: [] });
  });

  it("shows destructive toast when continuing without selected bank", () => {
    render(<DadosPage />);

    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Banco não selecionado",
    });
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    expect(mockConnectBank).not.toHaveBeenCalled();
  });

  it("blocks when selected bank has AUTHORISED consent", async () => {
    mockSelectedBank = defaultSelectedBank;
    mockSyncConsentsAsync.mockResolvedValue({
      consents: [
        {
          brandId: defaultSelectedBank.value,
          status: ConsentStatus.AUTHORISED,
        },
      ],
    });

    render(<DadosPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        variant: "destructive",
        description: "Você já tem conexão com o banco escolhido",
      })
    );
    expect(mockConnectBank).not.toHaveBeenCalled();
  });

  it("allows continue when selected bank has only REJECTED consent", async () => {
    mockSelectedBank = defaultSelectedBank;
    mockSyncConsentsAsync.mockResolvedValue({
      consents: [
        {
          brandId: defaultSelectedBank.value,
          status: ConsentStatus.REJECTED,
        },
      ],
    });

    render(<DadosPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() => expect(mockConnectBank).toHaveBeenCalledTimes(1));
    expect(toast).not.toHaveBeenCalledWith({
      variant: "destructive",
      description: "Você já tem conexão com o banco escolhido",
    });
  });

  it("allows continue when selected bank has AWAITING_AUTHORIZATION consent", async () => {
    mockSelectedBank = defaultSelectedBank;
    mockSyncConsentsAsync.mockResolvedValue({
      consents: [
        {
          brandId: defaultSelectedBank.value,
          status: ConsentStatus.AWAITING_AUTHORIZATION,
        },
      ],
    });

    render(<DadosPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() => expect(mockConnectBank).toHaveBeenCalledTimes(1));
    expect(toast).not.toHaveBeenCalledWith({
      variant: "destructive",
      description: "Você já tem conexão com o banco escolhido",
    });
  });
});
