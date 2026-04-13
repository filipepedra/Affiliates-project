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
import { useAuth, useSignIn } from "@clerk/nextjs";
import { emitWebBridgeResult } from "@/lib/mobile-bridge-events";

jest.mock("next/navigation", () => ({
  useSearchParams: jest.fn(),
  useRouter: jest.fn(),
}));

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
  useSignIn: jest.fn(),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebBridgeResult: jest.fn(),
}));

describe("MobileBridgePage", () => {
  const replace = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ replace });
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
    });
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
    });
  });

  it("emits success and redirects when ticket sign-in completes", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-1");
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
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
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
        name: "O Primeiro app de finanças inteligente",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Organize suas finanças em apenas um aplicativo, sem planilha e sem estresse."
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

  it("emits success and redirects when user is already signed in without ticket", async () => {
    const params = new URLSearchParams("handshakeId=hs-5");
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: true,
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
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
  });
});
