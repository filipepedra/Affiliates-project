/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import MobileBridgePage from "./page";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";
import { emitWebBridgeResult } from "@/lib/mobile-bridge-events";

jest.mock("next/navigation", () => ({
  useSearchParams: jest.fn(),
  useRouter: jest.fn(),
}));

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
  useClerk: jest.fn(),
  useSignIn: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  withScope: jest.fn((callback: (scope: unknown) => void) =>
    callback({
      setTag: jest.fn(),
      setExtra: jest.fn(),
    })
  ),
  captureMessage: jest.fn(),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebBridgeResult: jest.fn(),
}));

describe("MobileBridgePage", () => {
  const replace = jest.fn();
  const signOut = jest.fn().mockResolvedValue(undefined);
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        user: { clerkId: "user_expected", email: "expected@example.com" },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    (useRouter as jest.Mock).mockReturnValue({ replace });
    (useClerk as jest.Mock).mockReturnValue({ signOut });
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
      userId: null,
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it("emits failed result when ticket is missing", async () => {
    const params = new URLSearchParams("");
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: null,
      isLoaded: false,
      setActive: null,
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByText("Token inválido. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "ticket_missing",
      handshakeId: undefined,
      expectedClerkId: undefined,
      resolvedClerkId: undefined,
    });
  });

  it("emits success and redirects when ticket sign-in completes", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-1&expectedClerkId=user_expected"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_1",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        strategy: "ticket",
        ticket: "t1",
      });
    });
    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        handshakeId: "hs-1",
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_expected",
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("blocks ticket sign-in when backend identity differs from expected", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-mismatch&expectedClerkId=user_expected"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_1",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        user: { clerkId: "user_other", email: "other@example.com" },
      }),
    });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByText(
        "Não foi possível confirmar sua sessão. Toque em tentar novamente."
      )
    ).toBeInTheDocument();
    expect(signOut).toHaveBeenCalled();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "identity_mismatch",
      handshakeId: "hs-mismatch",
      expectedClerkId: "user_expected",
      resolvedClerkId: "user_other",
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it("signs out a residual web session before consuming a ticket for another user", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-residual&expectedClerkId=user_expected&bridgeSig=valid_sig"
    );

    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/mobile/session/bridge/verify") {
        return Promise.resolve({
          ok: true,
          json: async () => ({ valid: true }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ user: { clerkId: "user_expected" } }),
      });
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_previous",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create: jest.fn() },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(signOut).toHaveBeenCalled();
    });
    expect(emitWebBridgeResult).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "success" })
    );
  });

  it("verifies an existing matching web session against the backend before success", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-existing&expectedClerkId=user_expected"
    );
    const create = jest.fn();

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/me",
        expect.objectContaining({ cache: "no-store" })
      );
    });
    expect(create).not.toHaveBeenCalled();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "success",
      handshakeId: "hs-existing",
      expectedClerkId: "user_expected",
      resolvedClerkId: "user_expected",
    });
  });

  it("shows OAuth recovery UI and starts Google/Apple redirect flows after bridge failure", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-2");
    const create = jest.fn().mockRejectedValue(new Error("ticket expired"));
    const authenticateWithRedirect = jest.fn().mockResolvedValue(undefined);

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create, authenticateWithRedirect },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByRole("heading", {
        name: "O único agente de IA que cuida das suas finanças por você",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Organize seu dinheiro de um jeito simples e natural — sem planilhas, sem esforço e com resultado de verdade."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Não foi possível autenticar. Tente novamente.")
    ).toBeInTheDocument();

    await screen.findByRole("button", { name: "Entrar com Google" });
    fireEvent.click(screen.getByRole("button", { name: "Entrar com Google" }));
    await waitFor(() => {
      expect(authenticateWithRedirect).toHaveBeenCalledWith({
        strategy: "oauth_google",
        redirectUrl: "http://localhost/mobile-bridge?handshakeId=hs-2",
        redirectUrlComplete: "http://localhost/",
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Entrar com Apple" }));
    await waitFor(() => {
      expect(authenticateWithRedirect).toHaveBeenNthCalledWith(2, {
        strategy: "oauth_apple",
        redirectUrl: "http://localhost/mobile-bridge?handshakeId=hs-2",
        redirectUrlComplete: "http://localhost/",
      });
    });
  });

  it("keeps showing the error message if OAuth redirect rejects", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-5");
    const create = jest.fn().mockRejectedValue(new Error("ticket expired"));
    const authenticateWithRedirect = jest
      .fn()
      .mockRejectedValue(new Error("oauth failure"));

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create, authenticateWithRedirect },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await screen.findByRole("button", { name: "Entrar com Google" });
    fireEvent.click(screen.getByRole("button", { name: "Entrar com Google" }));
    await waitFor(() => {
      expect(authenticateWithRedirect).toHaveBeenCalled();
    });

    expect(
      await screen.findByText("Não foi possível autenticar. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        handshakeId: "hs-5",
      })
    );
  });

  it("falls back to bridge failure when ticket sign-in hangs", async () => {
    jest.useFakeTimers();

    const params = new URLSearchParams("ticket=t-timeout&handshakeId=hs-4");
    const create = jest.fn(
      () =>
        new Promise(() => {
          // Keep pending to simulate stalled Clerk ticket sign-in.
        })
    );

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await act(async () => {
      jest.advanceTimersByTime(15000);
    });

    expect(
      await screen.findByText("Não foi possível autenticar. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "clerk_unavailable",
      handshakeId: "hs-4",
      expectedClerkId: undefined,
      resolvedClerkId: undefined,
    });

    jest.useRealTimers();
  });

  it("does not consume the same ticket twice when rendered again", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-3");
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_2",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    const rendered = render(<MobileBridgePage />);
    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });

    rendered.rerender(<MobileBridgePage />);
    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  it("redirects to /welcome with needs_setup when ticket sign-in succeeds but DB user is missing", async () => {
    const params = new URLSearchParams(
      "ticket=t-welcome&handshakeId=hs-welcome&expectedClerkId=user_new"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_welcome",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: "unknown_user" }),
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
      userId: "user_new",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        reasonCode: "needs_setup",
        handshakeId: "hs-welcome",
        expectedClerkId: "user_new",
        resolvedClerkId: "user_new",
      });
    });
    expect(replace).toHaveBeenCalledWith("/welcome");
  });

  it("rejects ticket-race residual session when expectedClerkId is missing", async () => {
    const params = new URLSearchParams(
      "ticket=t-race&handshakeId=hs-race-no-id"
    );
    const create = jest
      .fn()
      .mockRejectedValue({ errors: [{ code: "session_exists" }] });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(signOut).toHaveBeenCalled();
    });
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "identity_mismatch",
      handshakeId: "hs-race-no-id",
      expectedClerkId: undefined,
      resolvedClerkId: undefined,
    });
    expect(fetchMock).not.toHaveBeenCalledWith("/api/me", expect.anything());
  });

  it("recovers from ticket-race when residual session matches expectedClerkId", async () => {
    const params = new URLSearchParams(
      "ticket=t-race&handshakeId=hs-race-match&expectedClerkId=user_expected"
    );
    const create = jest
      .fn()
      .mockRejectedValue({ errors: [{ code: "session_exists" }] });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        handshakeId: "hs-race-match",
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_expected",
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("fails with identity_mismatch on ticket-race when residual session has a different clerkId", async () => {
    const params = new URLSearchParams(
      "ticket=t-race&handshakeId=hs-race-mismatch&expectedClerkId=user_expected"
    );
    const create = jest
      .fn()
      .mockRejectedValue({ errors: [{ code: "session_exists" }] });
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ user: { clerkId: "user_other" } }),
    });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(signOut).toHaveBeenCalled();
    });
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "identity_mismatch",
      handshakeId: "hs-race-mismatch",
      expectedClerkId: "user_expected",
      resolvedClerkId: "user_other",
    });
  });

  it("redirects to /welcome with needs_setup on ticket-race when residual session lacks a DB user", async () => {
    const params = new URLSearchParams(
      "ticket=t-race&handshakeId=hs-race-welcome&expectedClerkId=user_expected"
    );
    const create = jest
      .fn()
      .mockRejectedValue({ errors: [{ code: "session_exists" }] });
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: "unknown_user" }),
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        reasonCode: "needs_setup",
        handshakeId: "hs-race-welcome",
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_expected",
      });
    });
    expect(replace).toHaveBeenCalledWith("/welcome");
  });

  it("falls back to expectedClerkId as resolvedClerkId when useAuth().userId is null on the needs_setup path", async () => {
    const params = new URLSearchParams(
      "ticket=t-welcome2&handshakeId=hs-welcome2&expectedClerkId=user_fresh"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_welcome2",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: "unknown_user" }),
    });

    // Simulates the moment right after setActive() where the Clerk session
    // is active but useAuth() has not re-rendered yet, so userId stays null.
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
      userId: null,
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        reasonCode: "needs_setup",
        handshakeId: "hs-welcome2",
        expectedClerkId: "user_fresh",
        resolvedClerkId: "user_fresh",
      });
    });
    expect(replace).toHaveBeenCalledWith("/welcome");
  });

  it("emits bridge failure on ticket-race when identity verification errors generically", async () => {
    const params = new URLSearchParams(
      "ticket=t-race&handshakeId=hs-race-fail&expectedClerkId=user_expected"
    );
    const create = jest
      .fn()
      .mockRejectedValue({ errors: [{ code: "session_exists" }] });
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByText("Não foi possível autenticar. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "clerk_unavailable",
      handshakeId: "hs-race-fail",
      expectedClerkId: "user_expected",
      resolvedClerkId: undefined,
    });
  });

  it("redirects to /welcome via existing-session lifecycle when residual session lacks DB user", async () => {
    const params = new URLSearchParams(
      "ticket=t-exist&handshakeId=hs-exist-welcome&expectedClerkId=user_expected"
    );
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: "unknown_user" }),
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create: jest.fn() },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        reasonCode: "needs_setup",
        handshakeId: "hs-exist-welcome",
        expectedClerkId: "user_expected",
        resolvedClerkId: "user_expected",
      });
    });
    expect(replace).toHaveBeenCalledWith("/welcome");
  });

  it("emits bridge failure when existing-session identity check returns a generic failure", async () => {
    const params = new URLSearchParams(
      "ticket=t-exist&handshakeId=hs-exist-fail&expectedClerkId=user_expected"
    );
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create: jest.fn() },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByText("Não foi possível autenticar. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "clerk_unavailable",
      handshakeId: "hs-exist-fail",
      expectedClerkId: "user_expected",
      resolvedClerkId: "user_expected",
    });
  });

  it("aborts the /api/me fetch when the identity-check timeout elapses", async () => {
    jest.useFakeTimers();

    const params = new URLSearchParams(
      "ticket=t-abort&handshakeId=hs-abort&expectedClerkId=user_expected"
    );
    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/me") {
        capturedSignal = init?.signal ?? undefined;
      }
      // Never resolves — simulates a stalled backend.
      return new Promise(() => {});
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create: jest.fn() },
      isLoaded: true,
      setActive: jest.fn(),
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(10000);
    });

    expect(capturedSignal?.aborted).toBe(true);

    jest.useRealTimers();
  });

  it("aborts the /api/me fetch when the component unmounts mid-request", async () => {
    const params = new URLSearchParams(
      "ticket=t-unmount&handshakeId=hs-unmount&expectedClerkId=user_expected"
    );
    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/me") {
        capturedSignal = init?.signal ?? undefined;
      }
      return new Promise(() => {});
    });

    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_expected",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create: jest.fn() },
      isLoaded: true,
      setActive: jest.fn(),
    });

    const rendered = render(<MobileBridgePage />);
    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });
    expect(capturedSignal?.aborted).toBe(false);

    rendered.unmount();

    expect(capturedSignal?.aborted).toBe(true);
  });

  it("emits retry_requested and signs out when user clicks 'Tentar novamente' on identity_mismatch", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-retry&expectedClerkId=user_expected"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_retry",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        user: { clerkId: "user_other", email: "other@example.com" },
      }),
    });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    const retryButton = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    (emitWebBridgeResult as jest.Mock).mockClear();
    signOut.mockClear();

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "failed",
          reasonCode: "retry_requested",
          handshakeId: "hs-retry",
          expectedClerkId: "user_expected",
        })
      );
    });
    await waitFor(() => {
      expect(signOut).toHaveBeenCalled();
    });
  });

  it("does not throw when signOut rejects during identity_mismatch retry", async () => {
    const params = new URLSearchParams(
      "ticket=t1&handshakeId=hs-retry-fail&expectedClerkId=user_expected"
    );
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_retry_fail",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        user: { clerkId: "user_other", email: "other@example.com" },
      }),
    });

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    const retryButton = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    (emitWebBridgeResult as jest.Mock).mockClear();
    signOut.mockClear();
    signOut.mockRejectedValueOnce(new Error("signOut failed"));

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith(
        expect.objectContaining({ reasonCode: "retry_requested" })
      );
    });
    await waitFor(() => {
      expect(signOut).toHaveBeenCalled();
    });
  });

  it("emits success and redirects when user is already signed in without ticket", async () => {
    const params = new URLSearchParams("handshakeId=hs-5");
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
      userId: "user_existing",
    });
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: null,
      isLoaded: false,
      setActive: null,
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        handshakeId: "hs-5",
        resolvedClerkId: "user_existing",
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
  });
});
