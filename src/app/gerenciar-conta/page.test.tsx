import "@testing-library/jest-dom";

import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";

import GerenciarContaPage from "./page";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockOpenUserProfile = jest.fn();
const mockSignOut = jest.fn();
const mockUserDelete = jest.fn();
const mockToast = jest.fn();
const mockEmitWebLogoutIntent = jest.fn();

jest.mock("@/hoc/withAuth", () => ({
  withAuth: <P,>(Component: React.ComponentType<P>) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: ReactNode }) => (
    <div data-testid="layout">{children}</div>
  ),
}));

jest.mock("@/components/title-header", () => ({
  TitleHeader: ({
    titleText,
    backButtonFunction,
  }: {
    titleText: string;
    backButtonFunction: () => void;
  }) => (
    <div>
      <button type="button" aria-label="Voltar" onClick={backButtonFunction}>
        back
      </button>
      <h1>{titleText}</h1>
    </div>
  ),
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({
    children,
    open,
  }: {
    children: ReactNode;
    open: boolean;
  }) => (open ? <div data-testid="drawer">{children}</div> : null),
  DrawerContent: ({
    children,
    stickyFooter,
  }: {
    children: ReactNode;
    stickyFooter?: ReactNode;
  }) => (
    <div>
      <div>{children}</div>
      <div>{stickyFooter}</div>
    </div>
  ),
  DrawerHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DrawerDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebLogoutIntent: (...args: unknown[]) =>
    mockEmitWebLogoutIntent(...args),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock("@clerk/nextjs", () => ({
  useUser: () => ({
    user: { delete: mockUserDelete },
  }),
  useClerk: () => ({
    openUserProfile: mockOpenUserProfile,
    signOut: mockSignOut,
  }),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

describe("GerenciarContaPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserDelete.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);
    delete (window as Window & { ReactNativeWebView?: unknown })
      .ReactNativeWebView;
  });

  it("renders the two primary action buttons", () => {
    render(<GerenciarContaPage />);

    expect(
      screen.getByRole("button", { name: "Editar perfil" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    ).toBeInTheDocument();
  });

  it("opens Clerk profile modal when clicking 'Editar perfil'", () => {
    render(<GerenciarContaPage />);

    fireEvent.click(screen.getByRole("button", { name: "Editar perfil" }));

    expect(mockOpenUserProfile).toHaveBeenCalledTimes(1);
  });

  it("opens confirmation drawer when clicking 'Excluir Conta'", () => {
    render(<GerenciarContaPage />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    );

    expect(screen.getByTestId("drawer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });

  it("closes the drawer without deleting when 'Cancelar' is clicked", () => {
    render(<GerenciarContaPage />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(mockUserDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  it("deletes the account and redirects to /sign-up on desktop", async () => {
    render(<GerenciarContaPage />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() => expect(mockUserDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mockEmitWebLogoutIntent).toHaveBeenCalledWith("user")
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-up"));
    // user.delete must precede emitWebLogoutIntent to avoid native-side
    // cookie clearing racing the Clerk API call.
    const deleteCallOrder = mockUserDelete.mock.invocationCallOrder[0];
    const emitCallOrder = mockEmitWebLogoutIntent.mock.invocationCallOrder[0];
    expect(deleteCallOrder).toBeLessThan(emitCallOrder);
  });

  it("skips router redirect when running inside the mobile WebView", async () => {
    (window as Window & { ReactNativeWebView?: { postMessage: () => void } })
      .ReactNativeWebView = { postMessage: () => undefined };

    render(<GerenciarContaPage />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() => expect(mockUserDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows a toast and keeps the user on the page when user.delete fails", async () => {
    mockUserDelete.mockRejectedValueOnce(new Error("clerk_failure"));

    render(<GerenciarContaPage />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir conta — abrir confirmação",
      })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() => expect(mockUserDelete).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não foi possível excluir" })
      )
    );
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockEmitWebLogoutIntent).not.toHaveBeenCalled();
  });
});
