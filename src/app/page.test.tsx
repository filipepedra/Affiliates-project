import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import DashboardPage from "./page";

const pushMock = jest.fn();
const replaceMock = jest.fn();
const getSearchParamMock = jest.fn(() => null);

const mockUseCurrentUser = jest.fn();
const mockUseConsents = jest.fn();
const mockUseAccounts = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
  useSearchParams: () => ({
    get: getSearchParamMock,
  }),
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => mockUseCurrentUser(),
}));

jest.mock("@/hooks/use-consents", () => ({
  useConsents: () => mockUseConsents(),
}));

jest.mock("@/hooks/use-accounts", () => ({
  useAccounts: () => mockUseAccounts(),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: jest.fn(),
  }),
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="layout">{children}</div>
  ),
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: ({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  ),
}));

jest.mock("@/components/empty-state", () => ({
  EmptyState: ({
    titleText,
    bodyText,
    ctaText,
    ctaFunction,
  }: {
    titleText: string;
    bodyText: string;
    ctaText?: string;
    ctaFunction?: () => void;
  }) => (
    <div>
      <h2>{titleText}</h2>
      <p>{bodyText}</p>
      {ctaText && ctaFunction ? (
        <button type="button" onClick={ctaFunction}>
          {ctaText}
        </button>
      ) : null}
    </div>
  ),
}));

jest.mock("@/components/bank-accounts-overview", () => ({
  BankAccountsOverview: () => <div>Resumo das contas</div>,
}));

jest.mock("@/components/consent-reauth-banner", () => ({
  ConsentReauthorizationBanner: ({
    consents,
  }: {
    consents: Array<{ id: string }>;
  }) => <div>Banner secundario ({consents.length})</div>,
}));

describe("DashboardPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    getSearchParamMock.mockReset();
    getSearchParamMock.mockReturnValue(null);

    mockUseCurrentUser.mockReturnValue({
      user: { cpf: "12345678900" },
      isFetched: true,
      isLoading: false,
    });
    mockUseConsents.mockReturnValue({
      consents: [],
      isLoadingConsents: false,
    });
    mockUseAccounts.mockReturnValue({
      isLoadingAccounts: false,
    });
  });

  it("does not redirect to /conectar-banco while consents are still loading", () => {
    mockUseConsents.mockReturnValue({
      consents: [],
      isLoadingConsents: true,
    });
    mockUseAccounts.mockReturnValue({
      isLoadingAccounts: true,
    });

    render(<DashboardPage />);

    expect(screen.getAllByTestId("skeleton")).not.toHaveLength(0);
    expect(pushMock).not.toHaveBeenCalledWith("/conectar-banco");
  });

  it("shows the first-connection empty state with CTA to /conectar-banco", () => {
    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "Conecte sua primeira conta" })
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalledWith("/conectar-banco");

    fireEvent.click(screen.getByRole("button", { name: "Conectar banco" }));

    expect(pushMock).toHaveBeenCalledWith("/conectar-banco");
  });

  it("shows the reconnect empty state with CTA to /nova-conexao", () => {
    mockUseConsents.mockReturnValue({
      consents: [
        {
          id: "consent-1",
          brandId: "brand-1",
          clientId: "client-1",
          status: "REJECTED",
          organization: { name: "Banco Teste", logo: null },
        },
      ],
      isLoadingConsents: false,
    });

    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "Reconecte suas contas" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reconectar banco" }));

    expect(pushMock).toHaveBeenCalledWith("/nova-conexao");
  });

  it("shows the overview plus secondary banner when consents are mixed", () => {
    mockUseConsents.mockReturnValue({
      consents: [
        {
          id: "consent-authorized",
          brandId: "brand-1",
          clientId: "client-1",
          status: "AUTHORISED",
          organization: { name: "Banco A", logo: null },
        },
        {
          id: "consent-rejected",
          brandId: "brand-2",
          clientId: "client-2",
          status: "REJECTED",
          organization: { name: "Banco B", logo: null },
        },
      ],
      isLoadingConsents: false,
    });

    render(<DashboardPage />);

    expect(screen.getByText("Resumo das contas")).toBeInTheDocument();
    expect(screen.getByText("Banner secundario (1)")).toBeInTheDocument();
  });
});
