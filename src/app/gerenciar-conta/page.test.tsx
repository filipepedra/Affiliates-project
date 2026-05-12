import "@testing-library/jest-dom";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import GerenciarContaPage from "./page";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockOpenUserProfile = jest.fn();
const mockSignOut = jest.fn();
const mockUserDelete = jest.fn();
const mockToast = jest.fn();
const mockEmitWebLogoutIntent = jest.fn();
const mockStartVerification = jest.fn();
const mockPrepareFirstFactor = jest.fn();
const mockAttemptFirstFactor = jest.fn();

const PRIMARY_EMAIL = "user@example.com";
const PRIMARY_EMAIL_ID = "idn_primary_email";
const EMAIL_ADDRESS_ID = "idn_email_1";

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
  Drawer: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div data-testid="drawer">{children}</div> : null,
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
  emitWebLogoutIntent: (...args: unknown[]) => mockEmitWebLogoutIntent(...args),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock("@clerk/nextjs", () => ({
  useUser: () => ({
    user: {
      delete: mockUserDelete,
      primaryEmailAddress: {
        id: PRIMARY_EMAIL_ID,
        emailAddress: PRIMARY_EMAIL,
      },
    },
  }),
  useSession: () => ({
    session: {
      __experimental_startVerification: (...args: unknown[]) =>
        mockStartVerification(...args),
      __experimental_prepareFirstFactorVerification: (...args: unknown[]) =>
        mockPrepareFirstFactor(...args),
      __experimental_attemptFirstFactorVerification: (...args: unknown[]) =>
        mockAttemptFirstFactor(...args),
    },
  }),
  useClerk: () => ({
    openUserProfile: mockOpenUserProfile,
    signOut: mockSignOut,
  }),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

function openDrawer() {
  fireEvent.click(
    screen.getByRole("button", {
      name: "Excluir conta — abrir confirmação",
    })
  );
}

async function reachVerifyStep() {
  openDrawer();
  fireEvent.click(
    screen.getByRole("button", { name: "Excluir conta — continuar" })
  );
  await waitFor(() => expect(mockStartVerification).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    ).toBeInTheDocument()
  );
}

describe("GerenciarContaPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserDelete.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);
    mockStartVerification.mockResolvedValue({
      supportedFirstFactors: [
        { strategy: "email_code", emailAddressId: EMAIL_ADDRESS_ID },
        {
          strategy: "email_code",
          emailAddressId: PRIMARY_EMAIL_ID,
        },
      ],
    });
    mockPrepareFirstFactor.mockResolvedValue(undefined);
    mockAttemptFirstFactor.mockResolvedValue({ status: "complete" });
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

  it("opens confirmation drawer with the warning step", () => {
    render(<GerenciarContaPage />);

    openDrawer();

    expect(screen.getByTestId("drawer")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Excluir conta — continuar" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Excluir conta — confirmar" })
    ).not.toBeInTheDocument();
  });

  it("closes the drawer without starting verification when 'Cancelar' is clicked", () => {
    render(<GerenciarContaPage />);

    openDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(mockStartVerification).not.toHaveBeenCalled();
    expect(mockUserDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  it("prepares email_code verification matching the primary email id", async () => {
    render(<GerenciarContaPage />);

    await reachVerifyStep();

    expect(mockStartVerification).toHaveBeenCalledWith({
      level: "firstFactor",
    });
    // Should pick the factor whose emailAddressId matches user.primaryEmailAddress.id.
    expect(mockPrepareFirstFactor).toHaveBeenCalledWith({
      strategy: "email_code",
      emailAddressId: PRIMARY_EMAIL_ID,
    });
  });

  it("shows a toast and stays on warn step when prepareFirstFactor fails", async () => {
    mockStartVerification.mockRejectedValueOnce(new Error("network"));

    render(<GerenciarContaPage />);

    openDrawer();
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — continuar" })
    );

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não foi possível enviar o código" })
      )
    );
    expect(
      screen.queryByRole("button", { name: "Excluir conta — confirmar" })
    ).not.toBeInTheDocument();
    expect(mockUserDelete).not.toHaveBeenCalled();
  });

  it("shows a toast when Clerk returns no email_code factor", async () => {
    mockStartVerification.mockResolvedValueOnce({ supportedFirstFactors: [] });

    render(<GerenciarContaPage />);

    openDrawer();
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — continuar" })
    );

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não foi possível enviar o código" })
      )
    );
    expect(mockPrepareFirstFactor).not.toHaveBeenCalled();
  });

  it("deletes the account after a successful email_code verification on desktop", async () => {
    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "123456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() =>
      expect(mockAttemptFirstFactor).toHaveBeenCalledWith({
        strategy: "email_code",
        code: "123456",
      })
    );
    await waitFor(() => expect(mockUserDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mockEmitWebLogoutIntent).toHaveBeenCalledWith("user")
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-up"));

    // user.delete must precede emitWebLogoutIntent so the native bridge does
    // not clear cookies before the Clerk request completes.
    const deleteCallOrder = mockUserDelete.mock.invocationCallOrder[0];
    const emitCallOrder = mockEmitWebLogoutIntent.mock.invocationCallOrder[0];
    expect(deleteCallOrder).toBeLessThan(emitCallOrder);
  });

  it("skips router redirect when running inside the mobile WebView", async () => {
    (
      window as Window & { ReactNativeWebView?: { postMessage: () => void } }
    ).ReactNativeWebView = { postMessage: () => undefined };

    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "123456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() => expect(mockUserDelete).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("does not call user.delete when attemptFirstFactor throws", async () => {
    mockAttemptFirstFactor.mockRejectedValueOnce(
      new Error("clerk_verification_failed")
    );

    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "000000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() =>
      expect(mockAttemptFirstFactor).toHaveBeenCalledTimes(1)
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Código inválido")
    );
    expect(mockUserDelete).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockEmitWebLogoutIntent).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    ).toBeInTheDocument();
  });

  it("does not call user.delete when attemptFirstFactor resolves with non-complete status", async () => {
    mockAttemptFirstFactor.mockResolvedValueOnce({
      status: "needs_first_factor",
    });

    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "000000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() =>
      expect(mockAttemptFirstFactor).toHaveBeenCalledTimes(1)
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Código inválido")
    );
    expect(mockUserDelete).not.toHaveBeenCalled();
    expect(mockEmitWebLogoutIntent).not.toHaveBeenCalled();
  });

  it("clears the inline error when the code input changes after an invalid attempt", async () => {
    mockAttemptFirstFactor.mockRejectedValueOnce(new Error("invalid"));

    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "000000" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Excluir conta — confirmar" })
    );

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Código inválido")
    );

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "111111" },
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("resends the code by calling prepareFirstFactor again without re-running startVerification", async () => {
    render(<GerenciarContaPage />);

    await reachVerifyStep();
    expect(mockStartVerification).toHaveBeenCalledTimes(1);
    expect(mockPrepareFirstFactor).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reenviar código" }));

    await waitFor(() =>
      expect(mockPrepareFirstFactor).toHaveBeenCalledTimes(2)
    );
    expect(mockStartVerification).toHaveBeenCalledTimes(1);
  });

  it("shows a toast when the resend call fails", async () => {
    render(<GerenciarContaPage />);

    await reachVerifyStep();
    mockPrepareFirstFactor.mockRejectedValueOnce(new Error("network"));

    fireEvent.click(screen.getByRole("button", { name: "Reenviar código" }));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Não foi possível enviar o código" })
      )
    );
    expect(mockUserDelete).not.toHaveBeenCalled();
  });

  it("does not call user.delete when the user cancels from the verify step", async () => {
    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(mockUserDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  it("shows a toast and keeps the user on the page when user.delete fails", async () => {
    mockUserDelete.mockRejectedValueOnce(new Error("clerk_failure"));

    render(<GerenciarContaPage />);

    await reachVerifyStep();

    fireEvent.change(screen.getByLabelText("Código de verificação"), {
      target: { value: "123456" },
    });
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
