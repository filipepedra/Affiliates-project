import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import EscolherBancoPage from "./page";
import { toast } from "@/hooks/use-toast";
import { ConsentStatus } from "@prisma/client";

const mockSetSelectedBank = jest.fn();
const mockSyncConsentsAsync = jest.fn();
const mockPush = jest.fn();
const defaultSelectedBank = {
  value: "banco-1",
  label: "Banco 1",
  logo: "",
};
let mockSelectedBank: typeof defaultSelectedBank | null = null;

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock("@/hooks/use-safe-back", () => ({
  useSafeBack: () => jest.fn(),
}));

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => <img alt="" {...props} />,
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

jest.mock("@/components/ui/command", () => ({
  Command: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandInput: ({
    onValueChange,
  }: {
    onValueChange?: (value: string) => void;
  }) => (
    <input
      aria-label="Digite o nome do banco..."
      onChange={event => onValueChange?.(event.target.value)}
    />
  ),
  CommandList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandEmpty: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  CommandGroup: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  CommandItem: ({
    children,
    onSelect,
  }: {
    children: ReactNode;
    onSelect?: () => void;
  }) => <button onClick={onSelect}>{children}</button>,
}));

jest.mock("@/hooks/use-institutions", () => ({
  useInstitutions: () => ({
    data: [],
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-bank-connection", () => ({
  useBankConnection: () => ({
    isConnecting: false,
  }),
}));

jest.mock("@/contexts/BankSelectionContext", () => ({
  useBankSelection: () => ({
    selectedBank: mockSelectedBank,
    setSelectedBank: mockSetSelectedBank,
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

describe("nova-conexao/selecionar-banco page", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSelectedBank = null;
    mockSyncConsentsAsync.mockResolvedValue({ consents: [] });
  });

  it("shows destructive toast when continuing without selecting bank", () => {
    render(<EscolherBancoPage />);

    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      description: "Selecione um banco para continuar",
    });
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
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

    render(<EscolherBancoPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        variant: "destructive",
        description: "Você já tem conexão com o banco escolhido",
      })
    );
    expect(mockPush).not.toHaveBeenCalled();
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

    render(<EscolherBancoPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/nova-conexao/detalhes")
    );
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

    render(<EscolherBancoPage />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/nova-conexao/detalhes")
    );
    expect(toast).not.toHaveBeenCalledWith({
      variant: "destructive",
      description: "Você já tem conexão com o banco escolhido",
    });
  });
});
