import "@testing-library/jest-dom";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import DashboardPage from "./page";
import { POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED } from "@/lib/mobile-bridge-observability";

const pushMock = jest.fn();
const replaceMock = jest.fn();
const getSearchParamMock = jest.fn<string | null, [string]>(() => null);
const mockToast = jest.fn();

const mockUseCurrentUser = jest.fn();
const mockUseConsents = jest.fn();
const mockUseAccounts = jest.fn();
const mockCapture = jest.fn();
const mockUseAuth = jest.fn<
  { isLoaded: boolean; isSignedIn: boolean },
  []
>();

const routerMock = { push: pushMock, replace: replaceMock };
const searchParamsMock = { get: getSearchParamMock };

jest.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  useSearchParams: () => searchParamsMock,
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@clerk/nextjs", () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: mockCapture }),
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
    toast: mockToast,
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

describe("DashboardPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    mockToast.mockClear();
    mockCapture.mockClear();
    delete (window as { ReactNativeWebView?: unknown }).ReactNativeWebView;
    getSearchParamMock.mockReset();
    getSearchParamMock.mockReturnValue(null);
    mockUseAuth.mockReset();
    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });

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

    expect(screen.getByTestId("home-loading-spinner")).toBeInTheDocument();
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
      screen.getByRole("heading", { name: "Reconectar bancos" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reconectar" }));

    expect(pushMock).toHaveBeenCalledWith("/nova-conexao");
  });

  it("shows the overview without secondary banner when consents are mixed", () => {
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
    expect(
      screen.queryByRole("heading", { name: "Reconectar bancos" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reconectar" })
    ).not.toBeInTheDocument();
  });

  it("shows the overview without secondary banner when all consents are authorized", () => {
    mockUseConsents.mockReturnValue({
      consents: [
        {
          id: "consent-authorized",
          brandId: "brand-1",
          clientId: "client-1",
          status: "AUTHORISED",
          organization: { name: "Banco A", logo: null },
        },
      ],
      isLoadingConsents: false,
    });

    render(<DashboardPage />);

    expect(screen.getByText("Resumo das contas")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Reconectar bancos" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reconectar" })
    ).not.toBeInTheDocument();
  });

  it("shows access denied toast and clears the URL error parameter", async () => {
    getSearchParamMock.mockReturnValue("access-denied");

    render(<DashboardPage />);

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        title: "Acesso Negado",
        description:
          "Você não tem permissão para acessar a área administrativa.",
        variant: "destructive",
      });
    });
    expect(replaceMock).toHaveBeenCalledWith("/");
  });

  it("shows auth error toast and clears the URL error parameter", async () => {
    getSearchParamMock.mockReturnValue("auth-error");

    render(<DashboardPage />);

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        title: "Erro de Autenticação",
        description:
          "Ocorreu um erro ao verificar suas permissões. Tente novamente.",
        variant: "destructive",
      });
    });
    expect(replaceMock).toHaveBeenCalledWith("/");
  });

  it("emits mobile_bridge_dashboard_mounted PostHog event when inside WebView", async () => {
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: jest.fn(),
    };

    render(<DashboardPage />);

    await waitFor(() => {
      expect(mockCapture).toHaveBeenCalledWith(
        POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED
      );
    });
  });

  it("does not emit mobile_bridge_dashboard_mounted PostHog event outside WebView", () => {
    render(<DashboardPage />);

    expect(mockCapture).not.toHaveBeenCalledWith(
      POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED
    );
  });

  it("redirects to /welcome only once when fetched user has no CPF and shows skeleton", () => {
    mockUseCurrentUser.mockReturnValue({
      user: { cpf: null },
      isFetched: true,
      isLoading: false,
    });

    const { rerender } = render(<DashboardPage />);
    rerender(<DashboardPage />);
    rerender(<DashboardPage />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/welcome");
    expect(screen.getByTestId("home-loading-spinner")).toBeInTheDocument();
  });

  it("redirects to /welcome when user object itself is null", () => {
    mockUseCurrentUser.mockReturnValue({
      user: null,
      isFetched: true,
      isLoading: false,
    });

    render(<DashboardPage />);

    expect(replaceMock).toHaveBeenCalledWith("/welcome");
  });

  it("does not redirect to /welcome when CPF becomes available after mount", () => {
    mockUseCurrentUser.mockReturnValue({
      user: { cpf: "12345678900" },
      isFetched: true,
      isLoading: false,
    });

    const { rerender } = render(<DashboardPage />);
    mockUseCurrentUser.mockReturnValue({
      user: { cpf: "12345678900" },
      isFetched: true,
      isLoading: false,
    });
    rerender(<DashboardPage />);

    expect(replaceMock).not.toHaveBeenCalledWith("/welcome");
  });

  it("does not redirect to /welcome before user is fetched", () => {
    mockUseCurrentUser.mockReturnValue({
      user: undefined,
      isFetched: false,
      isLoading: true,
    });

    render(<DashboardPage />);

    expect(replaceMock).not.toHaveBeenCalledWith("/welcome");
  });

  it("does not redirect to /welcome when Clerk is not yet loaded", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false, isSignedIn: false });
    mockUseCurrentUser.mockReturnValue({
      user: { cpf: null },
      isFetched: true,
      isLoading: false,
    });

    render(<DashboardPage />);

    expect(replaceMock).not.toHaveBeenCalledWith("/welcome");
  });

  it("does not redirect to /welcome when user is signed out (lets withAuth handle it)", () => {
    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUseCurrentUser.mockReturnValue({
      user: { cpf: null },
      isFetched: true,
      isLoading: false,
    });

    render(<DashboardPage />);

    expect(replaceMock).not.toHaveBeenCalledWith("/welcome");
  });

  it("strips unknown error query params from the URL without toasting", async () => {
    getSearchParamMock.mockReturnValue("phishing-message");

    render(<DashboardPage />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/");
    });
    expect(mockToast).not.toHaveBeenCalled();
  });
});
